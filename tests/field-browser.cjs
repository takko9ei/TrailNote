/* Chromium field-entry regression against the built app. Synthetic locations only.
 * npm run build && node tests/field-browser.cjs
 * CHROME_PATH may point at a separate Chrome Headless Shell executable.
 */
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const origin = 'http://127.0.0.1:4193'
const dist = path.resolve(__dirname, '../dist')
const locationFixture = { latitude: 36.25, longitude: 139.75, accuracy: 10 }
const samples = ['Willow Reach', 'Fernbank Woods']
const button = (root, name) => root.getByRole('button', { name, exact: true })
const place = root => root.getByLabel('Place', { exact: true })
const lat = root => root.getByLabel('Latitude', { exact: true })
const lng = root => root.getByLabel('Longitude', { exact: true })
const recent = root => root.getByRole('group', { name: 'Recent places' })
const editor = (page, name = 'New observation') => page.getByRole('dialog', { name, exact: true })

async function fixture(browser, permission, delayCallback = false) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Tokyo',
    isMobile: true,
    hasTouch: true,
    geolocation: locationFixture,
    serviceWorkers: 'block',
  })
  await context.grantPermissions(permission === 'granted' ? ['geolocation'] : [], { origin })
  await context.addInitScript(({ delayCallback }) => {
    const geolocation = navigator.geolocation
    const getCurrentPosition = geolocation.getCurrentPosition.bind(geolocation)
    const watchPosition = geolocation.watchPosition.bind(geolocation)
    window.fieldGeoRequests = []
    window.fieldGeoResults = []
    geolocation.getCurrentPosition = (success, error, options) => {
      window.fieldGeoRequests.push('get')
      return getCurrentPosition(result => {
        if (delayCallback) window.fieldGeoResults.push(() => success(result))
        else success(result)
      }, error, options)
    }
    geolocation.watchPosition = (...args) => { window.fieldGeoRequests.push('watch'); return watchPosition(...args) }
  }, { delayCallback })
  const out = [], errors = []
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) {
      if (/^https?:$/.test(url.protocol)) out.push(url.origin)
      return route.abort()
    }
    const target = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
    if (!target.startsWith(dist + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) return route.abort()
    return route.fulfill({ path: target })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  assert.equal(await page.evaluate(async () => (await navigator.permissions.query({ name: 'geolocation' })).state), permission)
  function verify() { assert.deepEqual(out, [], 'field recording must not make third-party HTTP requests'); assert.deepEqual(errors, [], 'no browser script errors') }
  return { page, context, verify }
}

async function add(page) {
  const addButton = button(page, 'New observation')
  await addButton.click()
  const entry = editor(page)
  await entry.waitFor()
  return entry
}
async function openCoordinates(entry) {
  const summary = entry.locator('summary').filter({ hasText: 'Coordinates' })
  if (!(await lat(entry).isVisible())) await summary.click()
  await lat(entry).waitFor()
}
async function setSpecies(entry, name) {
  await entry.getByRole('combobox', { name: 'Species' }).fill(name)
  await entry.getByLabel('Count', { exact: false }).focus()
}
async function save(entry) {
  await button(entry, 'Save observation').click()
  await entry.waitFor({ state: 'hidden' })
}
async function requests(page) { return page.evaluate(() => window.fieldGeoRequests) }
async function blankCoordinates(entry) {
  assert.equal(await lat(entry).inputValue(), '')
  assert.equal(await lng(entry).inputValue(), '')
}

async function granted(browser) {
  const { page, context, verify } = await fixture(browser, 'granted')
  try {
    await button(page, 'Try sample entries').click()
    await button(page, 'Grey Heron').waitFor()
    assert.deepEqual(await requests(page), [])
    const first = await add(page)
    await setSpecies(first, 'Field fixture wagtail')
    await place(first).fill('Synthetic Reed Walk')
    assert.equal(await recent(first).count(), 0, 'do not show journal samples as recent places')
    await openCoordinates(first)
    await blankCoordinates(first)
    assert.deepEqual(await requests(page), [], 'even an already-granted permission must not trigger an implicit request')
    await button(first, 'Use device location').click()
    await first.getByText('Coordinates filled. Review them before saving.', { exact: true }).waitFor()
    assert.deepEqual(await requests(page), ['get'])
    assert.equal(Number(await lat(first).inputValue()), locationFixture.latitude)
    assert.equal(Number(await lng(first).inputValue()), locationFixture.longitude)
    await save(first)
    await page.reload()
    await button(page, 'Field fixture wagtail').click()
    const saved = editor(page, 'Edit observation')
    await openCoordinates(saved)
    assert.equal(Number(await lat(saved).inputValue()), locationFixture.latitude)
    assert.equal(Number(await lng(saved).inputValue()), locationFixture.longitude)
    assert.deepEqual(await requests(page), [], 'reading stored coordinates must not request your current location')
    await button(saved, 'Close editor').click()

    const second = await add(page)
    await setSpecies(second, 'Field fixture reedling')
    const places = recent(second)
    await button(places, 'Synthetic Reed Walk').waitFor()
    for (const label of samples) assert.equal(await button(places, label).count(), 0)
    await openCoordinates(second)
    await blankCoordinates(second)
    await button(places, 'Synthetic Reed Walk').click()
    assert.equal(await place(second).inputValue(), 'Synthetic Reed Walk')
    await blankCoordinates(second)
    assert.deepEqual(await requests(page), [], 'choosing a recent place must not request geolocation or reuse its coordinates')
    await save(second)
    await button(page, 'Field fixture reedling').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow at 390px')
    verify()
    console.log('PASS granted 390px: geolocation explicit only, coordinates persist, verified recent personal place without reuse of coordinates')
  } finally { await context.close() }
}

async function denied(browser) {
  const { page, context, verify } = await fixture(browser, 'denied')
  try {
    const first = await add(page)
    await setSpecies(first, 'Field fixture plover')
    await place(first).fill('Synthetic Estuary')
    await openCoordinates(first)
    await blankCoordinates(first)
    assert.deepEqual(await requests(page), [])
    await button(first, 'Use device location').click()
    await first.getByText('Location access was denied. Enter coordinates manually, or leave them blank.', { exact: true }).waitFor()
    assert.deepEqual(await requests(page), ['get'])
    assert.equal(await place(first).inputValue(), 'Synthetic Estuary')
    await blankCoordinates(first)
    await lat(first).fill('0')
    await lng(first).fill('-123.45')
    await save(first)
    await page.reload()
    await button(page, 'Field fixture plover').click()
    const stored = editor(page, 'Edit observation')
    await openCoordinates(stored)
    assert.equal(await lat(stored).inputValue(), '0')
    assert.equal(await lng(stored).inputValue(), '-123.45')
    assert.deepEqual(await requests(page), [])
    verify()
    console.log('PASS denied 390px: genuine browser denial is actionable, draft retained, manual coordinates persist')
  } finally { await context.close() }
}

async function lateLocation(browser) {
  const { page, context, verify } = await fixture(browser, 'granted', true)
  try {
    const entry = await add(page)
    await setSpecies(entry, 'Field fixture kite')
    await openCoordinates(entry)
    await button(entry, 'Use device location').click()
    await page.waitForFunction(() => window.fieldGeoResults.length === 1)
    await button(entry, 'Cancel location request').click()
    await page.evaluate(() => window.fieldGeoResults.shift()())
    await blankCoordinates(entry)
    await button(entry, 'Use device location').click()
    await page.waitForFunction(() => window.fieldGeoResults.length === 1)
    await lat(entry).fill('-8')
    await lng(entry).fill('32')
    await page.evaluate(() => window.fieldGeoResults.shift()())
    assert.equal(await lat(entry).inputValue(), '-8')
    assert.equal(await lng(entry).inputValue(), '32')
    assert.deepEqual(await requests(page), ['get', 'get'])
    await save(entry)
    await button(page, 'Field fixture kite').waitFor()
    verify()
    console.log('PASS late callback 390px: cancel and manual entry invalidate pending geolocation')
  } finally { await context.close() }
}

async function collapsedInvalidCoordinates(browser) {
  const { page, context, verify } = await fixture(browser, 'granted')
  try {
    const entry = await add(page)
    const species = 'Field fixture coordinate correction'
    await setSpecies(entry, species)
    await place(entry).fill('Synthetic Marsh')
    await openCoordinates(entry)
    const coordinates = entry.locator('details.coordinates')
    const summary = coordinates.locator('summary')
    await lat(entry).fill('35.5')
    await lng(entry).fill('139.5')
    const consoleErrors = []
    page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    const coordState = input => input.evaluate(field => ({
      focused: field === document.activeElement,
      rangeOverflow: field.validity.rangeOverflow,
      hasMessage: field.validationMessage.length > 0,
    }))
    for (const [invalid, value, correction] of [[lat(entry), '91', '35.5'], [lng(entry), '181', '139.5']]) {
      await invalid.fill(value)
      await summary.click()
      assert.equal(await coordinates.evaluate(node => node.open), false)
      if (value === '91') await button(entry, 'Save observation').click()
      else await place(entry).press('Enter')
      assert.equal(await coordinates.evaluate(node => node.open), true, 'reveal collapsed coordinates before native validation focuses an invalid field')
      assert.deepEqual(await coordState(invalid), { focused: true, rangeOverflow: true, hasMessage: true })
      assert.equal(await entry.getByRole('combobox', { name: 'Species' }).inputValue(), species)
      assert.equal(await place(entry).inputValue(), 'Synthetic Marsh')
      assert.equal(await invalid.inputValue(), value)
      assert.equal(await button(page, species).count(), 0, 'invalid draft is not committed')
      await invalid.fill(correction)
    }
    assert.deepEqual(consoleErrors, [], 'validation must not attempt to focus a hidden field')
    await summary.click()
    await save(entry)
    assert.deepEqual(await requests(page), [], 'manual entry and validation do not request device location')
    await page.reload()
    await button(page, species).click()
    const saved = editor(page, 'Edit observation')
    await openCoordinates(saved)
    assert.equal(await lat(saved).inputValue(), '35.5')
    assert.equal(await lng(saved).inputValue(), '139.5')
    assert.deepEqual(await requests(page), [])
    verify()
    console.log('PASS collapsed invalid 390px: lat/lon revealed and focused, draft preserved, corrected coordinates persist')
  } finally { await context.close() }
}

;(async () => {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Run npm run build before the field browser regression.')
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--disable-background-networking'] })
  try { await granted(browser); await denied(browser); await lateLocation(browser); await collapsedInvalidCoordinates(browser) }
  finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
