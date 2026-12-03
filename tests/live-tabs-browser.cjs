const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { chromium, firefox, webkit } = require('playwright')
const engines = new Map(Object.entries({ chromium, firefox, webkit }))
const engine = (process.env.TRAIL_BROWSER ?? 'chromium').trim().toLowerCase()
if (!engines.has(engine)) throw new Error(`Unsupported TRAIL_BROWSER "${engine}". Choose chromium, firefox, or webkit.`)
const executablePath = process.env.TRAIL_BROWSER_PATH || (engine === 'chromium' ? process.env.CHROME_PATH : undefined)

const origin = 'http://localhost:4198'
const dist = path.resolve(__dirname, '../dist')
const nav = (page, name) => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()
const sighting = (page, name) => page.getByRole('button', { name, exact: true })
const editor = (page, label = 'Edit observation') => page.getByRole('dialog', { name: label, exact: true })
const notes = dialog => dialog.getByLabel('Field notes')
const save = dialog => dialog.getByRole('button', { name: 'Save observation', exact: true })
const exact = (page, text) => page.getByText(text, { exact: true })

async function create(page, species, note, coordinates) {
  await sighting(page, 'New observation').click()
  const dialog = editor(page, 'New observation')
  await dialog.getByRole('combobox', { name: 'Species' }).fill(species)
  await notes(dialog).fill(note)
  if (coordinates) {
    await dialog.locator('summary').filter({ hasText: 'Coordinates' }).click()
    await dialog.getByLabel('Latitude').fill('35.68')
    await dialog.getByLabel('Longitude').fill('139.75')
  }
  await save(dialog).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function deleteSighting(page, species) {
  await sighting(page, species).click()
  const dialog = editor(page)
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete observation', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function backup(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'), sighting(page, 'Download backup').click(),
  ])
  return JSON.parse(fs.readFileSync(await download.path(), 'utf8'))
}
async function preview(page, archive) {
  await page.getByLabel('Open backup').setInputFiles({
    name: 'tabs-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)),
  })
  await page.getByRole('heading', { name: 'Review backup restore' }).waitFor()
  await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
}

async function run() {
  const options = { viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true }
  let profile, browser, context
  try {
    if (engine === 'webkit') {
      profile = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-live-tabs-webkit-'))
      context = await webkit.launchPersistentContext(profile, { ...options, executablePath })
    } else {
      browser = await engines.get(engine).launch({
        executablePath, ...(engine === 'chromium' ? { args: ['--disable-background-networking'] } : {}),
      })
      context = await browser.newContext(options)
    }
    const outside = [], errors = []
    const serveProduction = target => target.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { outside.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
    await serveProduction(context)
    async function tab(target = context) {
      const page = await target.newPage()
      page.setDefaultTimeout(12_000)
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(origin)
      return page
    }

    const a = await tab(), b = await tab()
    const empty = page => page.getByRole('heading', { name: /Every journal starts/ })
    await Promise.all([empty(a).waitFor(), empty(b).waitFor()])
    for (const page of [a, b]) {
      await page.evaluate(() => { window.trailLiveTabsDocument = true })
    }
    const species = 'Common Kingfisher'
    const search = b.getByRole('searchbox')
    await search.fill('river')
    await create(a, species, 'First river note', true)
    await exact(b, 'First river note').waitFor()
    assert.equal(await search.inputValue(), 'river', 'passive update preserves journal filter')
    await search.fill('')

    // Dirty editor stays mounted and does not steal DOM focus as backing data changes.
    await sighting(b, species).click()
    const dirty = editor(b)
    await notes(dirty).fill('Draft stays here')
    await notes(dirty).focus()
    await sighting(a, species).click()
    await notes(editor(a)).fill('A wins the edit')
    await save(editor(a)).click()
    await editor(a).waitFor({ state: 'hidden' })
    await exact(b, 'A wins the edit').waitFor({ state: 'attached' })
    assert.equal(await notes(dirty).inputValue(), 'Draft stays here')
    assert.equal(await notes(dirty).evaluate(el => document.activeElement === el), true)
    await save(dirty).click()
    await dirty.getByRole('alert').filter({ hasText: /changed or was removed/ }).waitFor()
    assert.equal(await notes(dirty).inputValue(), 'Draft stays here')
    await dirty.getByRole('button', { name: 'Close editor', exact: true }).click()
    await sighting(b, 'Discard').click()
    await dirty.waitFor({ state: 'hidden' })

    // Keep Map and Stats open while the other tab commits a delete and a save.
    await nav(b, 'Map')
    await b.getByRole('heading', { name: 'Places you noticed.' }).waitFor()
    await b.locator('.map-tally').filter({ hasText: /1\s+sighting pinned/ }).waitFor()
    await deleteSighting(a, species)
    await exact(b, 'No pinned sightings yet').waitFor()
    await nav(b, 'Stats')
    await b.getByRole('heading', { name: 'Patterns start with one sighting.' }).waitFor()
    await create(a, 'Grey Heron', 'Restorable field entry', true)
    await b.getByRole('region', { name: 'Top species' }).getByText('Grey Heron', { exact: true }).waitFor()

    // The open checklist's journal hint is derived from the live observations.
    await nav(b, 'Checklists')
    await b.getByPlaceholder('e.g. Winter river birds').fill('Shared-tab shortlist')
    await sighting(b, 'Create list').click()
    await b.getByRole('heading', { name: 'Shared-tab shortlist' }).waitFor()
    await b.getByPlaceholder('Search species or enter a new name').fill('Japanese Tit')
    await sighting(b, 'Add species').click()
    const checklistItem = b.getByRole('checkbox', { name: 'Japanese Tit', exact: true })
    await checklistItem.waitFor()
    const hint = exact(b, 'In your journal')
    assert.equal(await hint.count(), 0)
    await create(a, 'Japanese Tit', 'Observation linked to the checklist')
    await hint.waitFor()
    assert.equal(await checklistItem.isChecked(), false, 'the hint never automatically ticks the species')
    await deleteSighting(a, 'Japanese Tit')
    await hint.waitFor({ state: 'hidden' })

    // Keep Data open across a write, retain the user's staged review, and reject
    // stale confirmation instead of silently replacing data from another tab.
    await nav(a, 'Data')
    const snapshot = await backup(a)
    await nav(b, 'Data')
    await preview(b, snapshot)
    await nav(a, 'Journal')
    await create(a, 'Japanese Tit', 'Second committed field entry')
    await sighting(b, 'Replace with this backup').click()
    await exact(b, 'Your journal changed after this preview opened. Cancel and reopen the backup to review the updated data.').waitFor()
    let downloaded = await backup(b)
    assert.deepEqual(downloaded.observations.map(row => row.species).sort(), ['Grey Heron', 'Japanese Tit'])

    // The listener sees a confirmed replacement made in the other tab as well.
    await nav(b, 'Journal')
    await exact(b, 'Second committed field entry').waitFor()
    snapshot.observations[0].notes = 'Field note from committed restore'
    await nav(a, 'Data')
    await preview(a, snapshot)
    await sighting(a, 'Replace with this backup').click()
    await exact(a, 'Restored 1 observation and 1 checklist.').waitFor()
    await exact(b, 'Field note from committed restore').waitFor()
    await sighting(b, 'Japanese Tit').waitFor({ state: 'hidden' })
    await nav(b, 'Data')
    downloaded = await backup(b)
    assert.equal(downloaded.observations.length, 1)
    assert.equal(downloaded.observations[0].notes, 'Field note from committed restore')

    // Fault only the listener tab's observedAt index after it has a good snapshot.
    if (engine === 'chromium') {
      await nav(b, 'Journal')
      await search.fill('field')
      await search.focus()
      await b.evaluate(() => {
        const methods = ['openCursor', 'getAll', 'getAllRecords']
          .filter(name => typeof IDBIndex.prototype[name] === 'function')
        const methodsBefore = methods.map(name => [name, IDBIndex.prototype[name]])
        for (const [name, original] of methodsBefore) {
          IDBIndex.prototype[name] = function (...args) {
            if (this.name === 'observedAt' && this.objectStore.name === 'observations') {
              throw new DOMException('Synthetic live-only failure', 'SecurityError')
            }
            return Reflect.apply(original, this, args)
          }
        }
        window.undoLiveTabsFault = () => {
          for (const [name, original] of methodsBefore) IDBIndex.prototype[name] = original
        }
      })
      await nav(a, 'Journal')
      await create(a, 'Japanese Tit', 'Field note committed during fault')
      await sighting(b, 'Retry live updates').waitFor()
      await exact(b, 'Field note from committed restore').waitFor()
      assert.equal(await exact(b, 'Field note committed during fault').count(), 0)
      assert.equal(await search.inputValue(), 'field')
      assert.equal(await search.evaluate(el => document.activeElement === el), true)
      await b.evaluate(() => window.undoLiveTabsFault())
      await sighting(b, 'Retry live updates').click()
      await exact(b, 'Field note committed during fault').waitFor()
      await sighting(b, 'Retry live updates').waitFor({ state: 'hidden' })
      assert.equal(await search.inputValue(), 'field')
    }

    for (const page of [a, b]) {
      assert.equal(await page.evaluate(() => window.trailLiveTabsDocument), true, 'no document reload')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    }
    if (engine === 'chromium') {
      const blocked = await browser.newContext(options)
      try {
        await serveProduction(blocked)
        await blocked.addInitScript(() => {
          const open = IDBFactory.prototype.open
          IDBFactory.prototype.open = function (name, ...args) {
            if (name === 'trailnote-journal') throw new DOMException('Synthetic first-open denial', 'SecurityError')
            return Reflect.apply(open, this, [name, ...args])
          }
          window.allowTrailnoteOpen = () => { IDBFactory.prototype.open = open }
        })
        const page = await tab(blocked)
        const unavailable = page.getByRole('heading', { name: 'Local storage is unavailable', exact: true })
        await unavailable.waitFor()
        const add = sighting(page, 'New observation').first()
        assert.equal(await add.isDisabled(), true)
        assert.equal(await empty(page).count(), 0)
        await page.evaluate(() => {
          window.trailLiveTabsDocument = true
          window.allowTrailnoteOpen()
        })
        await sighting(page, 'Retry local storage').click()
        await empty(page).waitFor()
        await unavailable.waitFor({ state: 'hidden' })
        assert.equal(await add.isEnabled(), true)
        await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'New observation')
        assert.equal(await add.evaluate(button => button === document.activeElement), true)
        assert.equal(await page.evaluate(() => window.trailLiveTabsDocument), true, 'retry must not reload')
      } finally {
        await blocked.close()
      }
    }
    assert.deepEqual(outside, [])
    assert.deepEqual(errors, [])
    console.log(`Live tabs (${engine}): Journal search, Map, Stats, checklist hints and Data followed cross-tab saves/deletes/restores without reload; dirty editor focus/draft and stale restore protections held.`)
  } finally {
    try { await context?.close() }
    finally {
      try { await browser?.close() }
      finally { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2 }) }
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
