const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const origin = 'http://localhost:4173'
const dist = path.resolve(__dirname, '../dist')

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
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exit(1) })
