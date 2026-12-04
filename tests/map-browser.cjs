const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const origin = 'http://localhost:4173'
const dist = path.resolve(__dirname, '../dist')

async function mobileEmptyMapScroll(browser) {
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block',
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const external = [], errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { external.push(url.origin); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
    await page.goto(origin + '/#map')
    const map = page.getByRole('region', { name: 'Interactive observation map' })
    const scroll = () => page.evaluate(() => window.scrollY)
    const cdp = await context.newCDPSession(page)
    async function prepareSwipe() {
      await map.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 45))
      const box = await map.boundingBox()
      assert.ok(box)
      return { x: Math.round(box.x + box.width * .40), y: Math.round(box.y + box.height * .80) }
    }
    async function swipe({ x, y }, dx, dy, steps) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let step = 1; step <= steps; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * step / steps, y: y + dy * step / steps }] })
        await new Promise(resolve => setTimeout(resolve, 18))
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }

    await map.getByText('No pinned sightings yet', { exact: true }).waitFor()
    const emptyStart = await prepareSwipe()
    const before = await scroll()
    assert.ok(await page.evaluate(y => document.documentElement.scrollHeight - innerHeight > y + 25, before), 'leave scroll room below the empty map')
    await swipe(emptyStart, 0, -176, 11)
    await page.waitForFunction(y => window.scrollY > y + 25, before, { timeout: 2000 })
      .catch(() => assert.fail('an ordinary swipe started on the empty map must scroll the page'))
    assert.equal(await map.evaluate(el => el.classList.contains('is-dragging')), false)
    const emptyAfter = await scroll()

    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Journal', exact: true }).click()
    await page.getByRole('button', { name: 'New observation', exact: true }).click()
    const journal = page.getByRole('dialog', { name: 'New observation' })
    await journal.getByRole('combobox', { name: 'Species' }).fill('Synthetic map drag')
    await journal.locator('summary').filter({ hasText: 'Coordinates' }).click()
    await journal.getByLabel('Latitude', { exact: true }).fill('35.5')
    await journal.getByLabel('Longitude', { exact: true }).fill('139.5')
    await journal.getByRole('button', { name: 'Save observation', exact: true }).click()
    await journal.waitFor({ state: 'hidden' })
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Map', exact: true }).click()
    const pin = map.getByRole('button', { name: 'Show Synthetic map drag', exact: true })
    await pin.waitFor()
    const pinnedStart = await prepareSwipe()
    const pinStyle = await pin.getAttribute('style')
    const pinnedScroll = await scroll()
    await swipe(pinnedStart, 24, -40, 5)
    await page.waitForFunction(old => document.querySelector('.map-pin')?.getAttribute('style') !== old, pinStyle)
    assert.notEqual(await pin.getAttribute('style'), pinStyle, 'dragging a pinned map still pans')
    assert.equal(await scroll(), pinnedScroll, 'pinned map drag is not treated as page scroll')
    assert.equal(await map.evaluate(el => el.classList.contains('is-dragging')), false)
    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
    console.log(`Map touch 320 × 568: empty-map swipe scrolled from ${before} to ${emptyAfter}; pinned map still pans with the page stationary.`)
  } finally { await context.close() }
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
    const errors = [], external = []
    let landLoads = 0
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { external.push(url.origin); return route.abort() }
      const file = path.join(dist, url.pathname === '/' ? 'index.html' : url.pathname)
      if (!fs.existsSync(file)) return route.abort()
      if (url.pathname.endsWith('/map-land-50m.svg')) landLoads++
      return route.fulfill({ path: file })
    })
    await page.goto(origin + '/#map')
    await page.getByRole('heading', { name: 'Places you noticed.' }).waitFor()
    await page.getByText('No pinned sightings yet').waitFor()
    await page.evaluate(async () => {
      const rows = [
        ['tokyo-west', 'Grey Heron', 'Western marsh', { lat: 35.63, lng: 139.62 }],
        ['tokyo-east', 'Common Kingfisher', 'Eastern marsh', { lat: 35.70, lng: 139.89 }],
        ['greenwich', 'Japanese Tit', 'Null Island test', { lat: 0, lng: 0 }],
        ['unplaced', 'Varied Tit', 'An unpinned trail'],
      ]
      await new Promise((resolve, reject) => {
        const request = indexedDB.open('trailnote-journal')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const database = request.result
          const transaction = database.transaction('observations', 'readwrite')
          const store = transaction.objectStore('observations')
          transaction.oncomplete = () => { database.close(); resolve() }
          transaction.onerror = () => { database.close(); reject(transaction.error) }
          for (const [id, species, place, coordinates] of rows) store.put({
            id, species, place, coordinates, count: 1, observedAt: '2026-12-03T11:00:00.000Z', updatedAt: '2026-12-03T11:00:00.000Z', notes: '', photos: [],
          })
        }
      })
    })
    await page.reload()
    const map = page.getByRole('region', { name: 'Interactive observation map' })
    const list = page.getByRole('complementary', { name: 'Map sighting list' })
    await list.getByRole('button', { name: /Common Kingfisher/ }).waitFor()
    await list.getByText('0.0000° N, 0.0000° E').waitFor()
    await list.getByText('1 sighting without coordinates').click()
    await list.getByRole('button', { name: /Varied Tit/ }).click()
    await page.getByRole('dialog', { name: 'Edit observation' }).waitFor()
    await page.getByRole('button', { name: 'Close editor' }).click()
    await map.getByRole('button', { name: 'World view' }).click()
    await map.getByRole('button', { name: 'Show 2 nearby sightings' }).click()
    await list.getByRole('heading', { name: 'Selected sightings' }).waitFor()
    assert.equal(await list.getByRole('button', { name: /Japanese Tit/ }).count(), 0)
    await list.getByRole('button', { name: 'Focus selection' }).click()
    await map.getByRole('button', { name: 'Show Grey Heron at Western marsh' }).waitFor()
    await map.getByRole('button', { name: 'Show Common Kingfisher at Eastern marsh' }).waitFor()
    if (process.env.TRAIL_SCREENSHOTS) {
      fs.mkdirSync(process.env.TRAIL_SCREENSHOTS, { recursive: true })
      for (let i = 0; i < 3; i++) await map.getByRole('button', { name: 'Zoom out' }).click()
      await page.screenshot({ path: path.join(process.env.TRAIL_SCREENSHOTS, 'trailnote-map-desktop.png'), fullPage: true })
      await list.getByRole('button', { name: 'Focus selection' }).click()
    }
    const pin = map.getByRole('button', { name: 'Show Grey Heron at Western marsh' })
    const before = await pin.getAttribute('style')
    await map.focus()
    await map.press('ArrowRight')
    assert.notEqual(await pin.getAttribute('style'), before)
    const surface = await map.boundingBox()
    assert.ok(surface)
    await page.mouse.move(surface.x + surface.width * .42, surface.y + surface.height * .42)
    await page.mouse.down()
    await page.mouse.move(surface.x + surface.width * .48, surface.y + surface.height * .45, { steps: 4 })
    await page.mouse.up()
    await map.getByRole('button', { name: 'Fit all sightings' }).click()
    await list.getByRole('heading', { name: 'Pinned sightings' }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true)
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Map', exact: true }).waitFor()
    if (process.env.TRAIL_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.TRAIL_SCREENSHOTS, 'trailnote-map-mobile.png'), fullPage: true })
    assert.ok(landLoads > 0, 'local geography asset should load')
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [], 'map loads must not call external services')
    console.log('Map browser passed: local atlas, missing and zero coordinates, groups + zoom/pan, record editor, no outside network requests, 390px layout.')
    await mobileEmptyMapScroll(browser)
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exit(1) })
