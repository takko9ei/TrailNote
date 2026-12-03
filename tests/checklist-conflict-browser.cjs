const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { chromium, firefox, webkit } = require('playwright')
const engines = new Map(Object.entries({ chromium, firefox, webkit }))
const engine = (process.env.TRAIL_BROWSER ?? 'chromium').trim().toLowerCase()
if (!engines.has(engine)) throw new Error(`Unsupported TRAIL_BROWSER "${engine}". Choose chromium, firefox, or webkit.`)
const executablePath = process.env.TRAIL_BROWSER_PATH || (engine === 'chromium' ? process.env.CHROME_PATH : undefined)

const origin = 'http://localhost:4199'
const dist = path.resolve(__dirname, '../dist')
const nav = (page, name) => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const heading = (page, name) => page.getByRole('heading', { name, exact: true })
const species = (page, name) => page.getByRole('checkbox', { name, exact: true })
const renameField = page => page.getByLabel('Checklist name', { exact: true })
const conflict = /checklist (?:has )?changed|checklist.*(?:removed|another tab|restor)/i
const staleBackup = 'Your journal changed after this preview opened. Cancel and reopen the backup to review the updated data.'
async function download(page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'), button(page, 'Download backup').click(),
  ])
  const archive = JSON.parse(fs.readFileSync(await file.path(), 'utf8'))
  for (const row of archive.checklists) {
    assert.equal(Object.hasOwn(row, 'localLineage'), false)
    assert.equal(Object.hasOwn(row, 'localRevision'), false)
  }
  return archive
}
async function stage(page, archive) {
  await page.getByLabel('Open backup').setInputFiles({
    name: 'same-identity.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)),
  })
  await heading(page, 'Review backup restore').waitFor()
  await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
}
async function restore(page, archive) {
  await stage(page, archive)
  await button(page, 'Replace with this backup').click()
  await page.getByText('Restored 0 observations and 1 checklist.', { exact: true }).waitFor()
}

async function run() {
  const options = { viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true }
  let browser, context, profile
  try {
    if (engine === 'webkit') {
      profile = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-checklist-conflict-webkit-'))
      context = await webkit.launchPersistentContext(profile, { ...options, executablePath })
    } else {
      browser = await engines.get(engine).launch({
        executablePath, ...(engine === 'chromium' ? { args: ['--disable-background-networking'] } : {}),
      })
      context = await browser.newContext(options)
    }
    const outside = [], errors = []
    await context.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { outside.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
    async function tab() {
      const page = await context.newPage()
      page.setDefaultTimeout(12_000)
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(origin + '/#lists')
      await heading(page, 'Checklists').waitFor()
      await page.evaluate(() => { window.checklistTestDocument = true })
      return page
    }
    const a = await tab(), b = await tab()
    await a.getByLabel('New checklist', { exact: true }).fill('River field list')
    await button(a, 'Create list').click()
    await Promise.all([heading(a, 'River field list').waitFor(), heading(b, 'River field list').waitFor()])

    // Concurrent disjoint mutations must merge instead of replacing the list.
    await a.getByLabel('Add a species', { exact: true }).fill('Grey Heron')
    await b.getByLabel('Add a species', { exact: true }).fill('Japanese Tit')
    await Promise.all([button(a, 'Add species').click(), button(b, 'Add species').click()])
    for (const tab of [a, b]) {
      await species(tab, 'Grey Heron').waitFor()
      await species(tab, 'Japanese Tit').waitFor()
    }

    // Opening a delete prompt captures the target's revision, not its future identity.
    await button(b, 'Delete list').click()
    const prompt = b.getByRole('dialog', { name: 'Delete this checklist?' })
    await prompt.waitFor()
    await button(a, 'Rename').click()
    await renameField(a).fill('A renamed river list')
    await button(a, 'Save name').click()
    await heading(a, 'A renamed river list').waitFor()
    await button(prompt, 'Permanently delete list').click()
    await b.getByRole('alert').filter({ hasText: conflict }).waitFor()
    if (await prompt.isVisible()) await button(prompt, 'Keep list').click()
    await prompt.waitFor({ state: 'hidden' })
    await heading(b, 'A renamed river list').waitFor()
    await species(b, 'Grey Heron').waitFor()

    // The portable ID and timestamps are unchanged; only restored contents differ.
    await nav(a, 'Data')
    const archive = await download(a)
    assert.equal(archive.checklists.length, 1)
    const portable = archive.checklists[0]
    await button(b, 'Rename').click()
    await renameField(b).fill('B unsaved rename')
    const restored = structuredClone(archive)
    restored.checklists[0].name = 'Restored river list'
    restored.checklists[0].items.find(item => item.species === 'Grey Heron').completed = true
    await restore(a, restored)
    await button(b.getByRole('complementary', { name: 'Your checklist collection' }), /Restored river list/).waitFor()
    assert.equal(await renameField(b).inputValue(), 'B unsaved rename')
    await button(b, 'Save name').click()
    await b.getByRole('alert').filter({ hasText: conflict }).waitFor()
    assert.equal(await renameField(b).inputValue(), 'B unsaved rename')
    const afterRename = await download(a)
    assert.equal(afterRename.checklists[0].items.find(item => item.species === 'Grey Heron').completed, true)
    assert.equal(afterRename.checklists[0].name, 'Restored river list')
    for (const field of ['id', 'createdAt', 'updatedAt']) assert.equal(afterRename.checklists[0][field], portable[field], field)

    // A Data preview is likewise guarded even if the competing restore has the
    // same portable checklist ID and timestamp and no observations change.
    await nav(b, 'Data')
    await stage(b, archive)
    const updated = structuredClone(afterRename)
    updated.checklists[0].items.find(item => item.species === 'Japanese Tit').completed = true
    await restore(a, updated)
    await button(b, 'Replace with this backup').click()
    await b.getByText(staleBackup, { exact: true }).waitFor()
    await heading(b, 'Review backup restore').waitFor()
    const final = await download(b)
    assert.deepEqual(final.checklists, updated.checklists)
    for (const tab of [a, b]) {
      assert.equal(await tab.evaluate(() => window.checklistTestDocument), true, 'no reload')
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    }
    assert.deepEqual(outside, [])
    assert.deepEqual(errors, [])
    console.log(`Checklist conflicts (${engine}): disjoint species merged; stale delete and rename rejected, draft retained; checklist-only restore invalidated stale backup confirmation.`)
  } finally {
    try { await context?.close() }
    finally {
      try { await browser?.close() }
      finally { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2 }) }
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
