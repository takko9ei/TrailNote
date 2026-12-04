const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

const origin = 'http://localhost:4201'
const dist = path.resolve(__dirname, '../dist')
const laterFold = '2026-11-01T06:30:45.123Z'
const tokyoBoundary = '2025-12-31T16:15:37.456Z'
const archive = {
  format: 'trailnote-backup', version: 1, exportedAt: '2026-12-03T00:00:00.000Z', checklists: [],
  observations: [['fold', 'Common Kingfisher', laterFold], ['boundary', 'Grey Heron', tokyoBoundary]]
    .map(([id, species, date]) => ({ id, species, observedAt: date, updatedAt: date, place: '', notes: '', count: 1, photos: [] })),
}
const boundaryArchive = {
  ...archive,
  observations: [
    ['low', 'Lower boundary specimen', '0001-01-01T00:15:12.345+01:00'],
    ['high', 'Upper boundary specimen', '9999-12-31T23:45:06.789-01:00'],
    ['modern', 'Modern specimen', '2026-01-01T00:00:00Z'],
  ].map(([id, species, observedAt], i) => ({ id, species, observedAt, updatedAt: archive.exportedAt,
    place: id + ' fixture', notes: '', count: 1, photos: [], coordinates: { lat: i, lng: i } })),
}
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const nav = (page, name) => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()
const dialog = (page, name = 'Edit observation') => page.getByRole('dialog', { name, exact: true })
const time = scope => scope.getByLabel('Date and time')
const notes = scope => scope.getByLabel('Field notes')
const save = scope => button(scope, 'Save observation')

async function restore(page, fixture = archive) {
  await page.goto(origin + '/#data')
  await page.getByLabel('Open backup').setInputFiles({
    name: 'timezone-synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
  await button(page, 'Replace with this backup').click()
  await page.getByText(`Restored ${fixture.observations.length} observations and 0 checklists.`, { exact: true }).waitFor()
  await nav(page, 'Journal')
}
async function getExport(page) {
  await nav(page, 'Data')
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download backup').click()])
  return JSON.parse(fs.readFileSync(await download.path(), 'utf8')).observations
}
async function edit(page, species, expectedLocal) {
  await button(page, species).click()
  const editor = dialog(page)
  await time(editor).waitFor()
  assert.equal(await time(editor).inputValue(), expectedLocal)
  return editor
}
async function add(page, species, wallTime, draft) {
  await button(page, 'New observation').click()
  const editor = dialog(page, 'New observation')
  await editor.getByRole('combobox', { name: 'Species' }).fill(species)
  await time(editor).fill(wallTime)
  await notes(editor).fill(draft)
  await save(editor).click()
  return editor
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.TRAIL_BROWSER_PATH || process.env.CHROME_PATH,
    args: ['--disable-background-networking'],
  })
  const outside = [], errors = []
  try {
    for (const timezoneId of ['America/New_York', 'Asia/Tokyo', 'UTC']) {
      const context = await browser.newContext({ timezoneId, locale: 'en-US', viewport: { width: 390, height: 844 },
        acceptDownloads: true, serviceWorkers: 'block' })
      try {
        await context.route(/^https?:\/\//, async route => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) { outside.push(url.href); return route.abort() }
          const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
          if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
          return route.fulfill({ path: file })
        })
        const page = await context.newPage()
        page.setDefaultTimeout(12_000)
        page.on('pageerror', error => errors.push(error.message))
        await restore(page, timezoneId === 'UTC' ? boundaryArchive : archive)
        assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), timezoneId)
        if (timezoneId === 'America/New_York') {
          let editor = await edit(page, 'Common Kingfisher', '2026-11-01T01:30')
          await notes(editor).fill('Only notes were edited')
          await save(editor).click()
          await editor.waitFor({ state: 'hidden' })
          const [saved] = (await getExport(page)).filter(row => row.id === 'fold')
          assert.equal(saved.observedAt, laterFold, 'notes must not choose the earlier overlap or round seconds')
          assert.equal(saved.notes, 'Only notes were edited')

          await nav(page, 'Journal')
          editor = await edit(page, 'Common Kingfisher', '2026-11-01T01:30')
          await time(editor).fill('2026-11-01T02:30')
          await time(editor).fill('2026-11-01T01:30')
          await editor.getByLabel('Count').fill('4')
          await save(editor).click()
          await editor.waitFor({ state: 'hidden' })

          editor = await add(page, 'Japanese Tit', '2026-03-08T02:30', 'Keep this spring draft')
          await editor.getByRole('alert').filter({
            hasText: 'This local time does not exist because the clocks change. Choose a different time.',
          }).waitFor()
          assert.equal(await time(editor).inputValue(), '2026-03-08T02:30')
          assert.equal(await notes(editor).inputValue(), 'Keep this spring draft')
          assert.equal(await page.locator('article.observation-card').count(), 2, 'invalid wall clock time saves no observation')
          await time(editor).fill('2026-03-08T03:30')
          await save(editor).click()
          await editor.waitFor({ state: 'hidden' })

          await button(page, 'New observation').click()
          editor = dialog(page, 'New observation')
          const helper = await time(editor).getAttribute('aria-describedby')
          assert.ok(helper)
          assert.match(await page.locator('#' + helper).innerText(), /earlier occurrence/)
          await editor.getByRole('combobox', { name: 'Species' }).fill('Barn Swallow')
          await time(editor).fill('2026-11-01T01:30')
          await save(editor).click()
          await editor.waitFor({ state: 'hidden' })

          const rows = await getExport(page)
          const retained = rows.find(row => row.id === 'fold')
          assert.equal(retained.observedAt, laterFold)
          assert.equal(retained.count, 4)
          assert.equal(rows.find(row => row.species === 'Japanese Tit').observedAt, '2026-03-08T07:30:00.000Z')
          assert.equal(rows.find(row => row.species === 'Barn Swallow').observedAt, '2026-11-01T05:30:00.000Z')
        } else if (timezoneId === 'Asia/Tokyo') {
          const editor = await edit(page, 'Grey Heron', '2026-01-01T01:15')
          await editor.getByLabel('Count').fill('3')
          await save(editor).click()
          await editor.waitFor({ state: 'hidden' })
          await nav(page, 'Stats')
          const period = page.getByLabel('Reporting period')
          await period.selectOption('2026')
          assert.equal(await period.locator('option[value="2025"]').count(), 0, 'local January row does not produce a UTC 2025 reporting bucket')
          const sightings = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Sightings', exact: true }) })
          await sightings.getByText('2', { exact: true }).waitFor()
          const rows = await getExport(page)
          assert.equal(rows.find(row => row.id === 'boundary').observedAt, tokyoBoundary)
          assert.equal(rows.find(row => row.id === 'boundary').count, 3)
          assert.equal(rows.find(row => row.id === 'fold').observedAt, laterFold)
        } else {
          const names = ['Lower boundary specimen', 'Modern specimen', 'Upper boundary specimen']
          await button(page, names[0]).waitFor()
          const order = () => page.locator('article.observation-card h3').allTextContents()
          assert.deepEqual(await order(), [...names].reverse(), 'newest-first must include extended UTC years')
          await page.getByLabel('Sort observations').selectOption('oldest')
          assert.deepEqual(await order(), names)
          await nav(page, 'Map')
          const pinned = page.getByRole('list', { name: 'Pinned sightings', exact: true })
          await pinned.waitFor()
          assert.deepEqual(await pinned.locator('strong').allTextContents(), [...names].reverse())
          await nav(page, 'Journal')

          for (const name of [names[0], names[2]]) {
            const editor = await edit(page, name, '')
            assert.equal(await time(editor).evaluate(field => field.required), false)
            await notes(editor).fill('Changed only the boundary note')
            await save(editor).click()
            await editor.waitFor({ state: 'hidden' })
          }
          const firstExport = await getExport(page)
          assert.equal(firstExport.find(row => row.id === 'low').observedAt, '0000-12-31T23:15:12.345Z')
          assert.equal(firstExport.find(row => row.id === 'high').observedAt, '+010000-01-01T00:45:06.789Z')
          assert.equal(firstExport.find(row => row.id === 'low').notes, 'Changed only the boundary note')
          await nav(page, 'Journal')
          const editor = await edit(page, names[0], '')
          await time(editor).fill('2027-04-20T11:34')
          await save(editor).click()
          await editor.waitFor({ state: 'hidden' })
          const rows = await getExport(page)
          assert.equal(rows.find(row => row.id === 'low').observedAt, '2027-04-20T11:34:00.000Z')
          assert.equal(rows.find(row => row.id === 'high').observedAt, '+010000-01-01T00:45:06.789Z')
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      } finally { await context.close() }
    }
    assert.deepEqual(outside, [])
    assert.deepEqual(errors, [])
    console.log('Time browser (Chromium): DST gaps and repeats, Tokyo reporting years, and UTC extended-year sorting, note editing and explicit replacement all passed.')
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
