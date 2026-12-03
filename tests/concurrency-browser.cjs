const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

const origin = 'http://localhost:4197'
const dist = path.resolve(__dirname, '../dist')
const species = 'Common Kingfisher'
const conflictMessage = /This observation changed or was removed in another tab or by a restore/
const edit = page => page.getByRole('dialog', { name: 'Edit observation', exact: true })
const save = dialog => dialog.getByRole('button', { name: 'Save observation', exact: true })
const remove = dialog => dialog.getByRole('button', { name: 'Delete', exact: true })
const notes = dialog => dialog.getByLabel('Field notes')
const sighting = page => page.getByRole('button', { name: species, exact: true })
const empty = page => page.getByRole('heading', { name: /Every journal starts/ })
const nav = (page, name) => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()

async function open(page, expectedNote) {
  await sighting(page).click()
  const dialog = edit(page)
  await dialog.waitFor()
  assert.equal(await notes(dialog).inputValue(), expectedNote)
  return dialog
}
async function write(dialog, text) {
  await notes(dialog).fill(text)
  await save(dialog).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function confirmDelete(page, dialog) {
  await remove(dialog).click()
  const confirmation = page.getByRole('alertdialog', { name: 'Permanently delete this observation and its photos?' })
  await confirmation.getByRole('button', { name: 'Delete observation', exact: true }).click()
  await confirmation.waitFor({ state: 'hidden' })
}
async function rejected(dialog, draft) {
  await dialog.getByRole('alert').filter({ hasText: conflictMessage }).waitFor()
  assert.equal(await notes(dialog).inputValue(), draft, 'rejected operation must preserve the draft')
  assert.equal(await save(dialog).isDisabled(), true)
  assert.equal(await remove(dialog).isDisabled(), true)
}
async function discard(page, dialog) {
  await dialog.getByRole('button', { name: 'Close editor', exact: true }).click()
  const confirmation = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
  await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function restoreEqualTimestamp(page) {
  await nav(page, 'Data')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup', exact: true }).click(),
  ])
  const portable = JSON.parse(fs.readFileSync(await download.path(), 'utf8'))
  assert.equal(portable.observations.length, 1)
  portable.observations[0].notes = 'Restored version with the same portable timestamp'
  await page.getByLabel('Open backup').setInputFiles({
    name: 'replacement.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(portable)),
  })
  await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
  await page.getByRole('button', { name: 'Replace with this backup' }).click()
  await page.getByText('Restored 1 observation and 0 checklists.', { exact: true }).waitFor()
  await nav(page, 'Journal')
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.TRAIL_BROWSER_PATH || process.env.CHROME_PATH,
    args: ['--disable-background-networking'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true })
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
      page.setDefaultTimeout(15_000)
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(origin)
      return page
    }

    const a = await tab()
    await empty(a).waitFor()
    await a.getByRole('button', { name: 'New observation', exact: true }).click()
    const add = a.getByRole('dialog', { name: 'New observation', exact: true })
    await add.getByRole('combobox', { name: 'Species' }).fill(species)
    await write(add, 'Initial sighting')
    const b = await tab()

    let aEditor = await open(a, 'Initial sighting')
    let bEditor = await open(b, 'Initial sighting')
    await notes(bEditor).fill('B stale save draft')
    await write(aEditor, 'A first winning revision')
    await save(bEditor).click()
    await rejected(bEditor, 'B stale save draft')
    await discard(b, bEditor)

    aEditor = await open(a, 'A first winning revision')
    bEditor = await open(b, 'A first winning revision')
    await notes(bEditor).fill('B stale delete draft')
    await write(aEditor, 'A second winning revision')
    await confirmDelete(b, bEditor)
    await rejected(bEditor, 'B stale delete draft')
    await discard(b, bEditor)

    bEditor = await open(b, 'A second winning revision')
    await notes(bEditor).fill('B draft predating the restore')
    await restoreEqualTimestamp(a)
    await save(bEditor).click()
    await rejected(bEditor, 'B draft predating the restore')
    await discard(b, bEditor)

    aEditor = await open(a, 'Restored version with the same portable timestamp')
    bEditor = await open(b, 'Restored version with the same portable timestamp')
    await notes(bEditor).fill('B must not recreate this record')
    await confirmDelete(a, aEditor)
    await aEditor.waitFor({ state: 'hidden' })
    await empty(a).waitFor()
    await save(bEditor).click()
    await rejected(bEditor, 'B must not recreate this record')
    await discard(b, bEditor)
    await Promise.all([a.reload(), b.reload()])
    for (const page of [a, b]) {
      await empty(page).waitFor()
      assert.equal(await page.getByRole('article').count(), 0)
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(outside, [])
    console.log('Two-tab production regression passed: stale save/delete and same-timestamp restore conflicts, draft preservation, and no deleted-record resurrection.')
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })

