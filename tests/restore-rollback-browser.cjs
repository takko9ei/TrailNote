const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

const origin = 'http://localhost:4203'
const dist = path.resolve(__dirname, '../dist')
const date = '2026-12-04T00:00:00.000Z'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwzQsFAAHsAQEMctWhAAAAAElFTkSuQmCC'
function backup(label, count) {
  return {
    format: 'trailnote-backup', version: 1, exportedAt: date,
    observations: Array.from({ length: count }, (_, i) => ({
      id: label + '-bird-' + i, species: i ? 'Grey Heron' : 'Common Kingfisher',
      observedAt: date, updatedAt: date, count: i + 1, place: 'Synthetic marsh ' + label,
      notes: '野鳥の記録 ' + label, coordinates: { lat: 12.25 + i, lng: -22.5 },
      photos: i ? [] : [{ id: label + '-photo', name: '原本.png', mime: 'image/png', base64: png }],
    })),
    checklists: [{
      id: label + '-list', name: 'Synthetic list ' + label, archived: label === 'old',
      createdAt: date, updatedAt: date,
      items: [{ id: label + '-item', species: 'Grey Heron', completed: label === 'old' }],
    }],
  }
}
function payload({ format, version, observations, checklists }) {
  return {
    format, version, checklists,
    observations: [...observations].sort((a, b) => a.id.localeCompare(b.id)),
  }
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, args: ['--disable-background-networking'],
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true,
    })
    const outside = [], errors = []
    await context.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { outside.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
    await context.addInitScript(() => {
      // Fault injection in the disposable browser only. Use real successful
      // IndexedDB requests, then abort the encompassing write transaction.
      // No mocked promise, fake storage, or app hook can produce a passing test.
      const add = IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add = function (value) {
        const request = add.apply(this, arguments)
        if (window.abortTrailNoteRestore && this.transaction.db.name === 'trailnote-journal' &&
            this.name === 'checklists' && value?.id === 'new-list') {
          window.abortTrailNoteRestore = false
          const txn = this.transaction
          request.addEventListener('success', () => {
            const obs = txn.objectStore('observations'), lists = txn.objectStore('checklists')
            const checks = [
              obs.get('old-bird-0'), obs.get('new-bird-0'), obs.get('new-bird-1'),
              lists.get('old-list'), lists.get('new-list'),
            ]
            checks.at(-1).addEventListener('success', () => {
              window.trailNotePendingKeys = checks.map(check => check.result?.id ?? null)
              txn.abort()
            }, { once: true })
            txn.addEventListener('abort', () => { window.trailNoteAbortCount = (window.trailNoteAbortCount ?? 0) + 1 }, { once: true })
          }, { once: true })
        }
        return request
      }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    page.on('pageerror', error => errors.push(error.message))
    const button = (name, tab = page) => tab.getByRole('button', { name, exact: true })
    const open = async archive => {
      await page.getByLabel('Open backup').setInputFiles({
        name: 'restore-rollback.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)),
      })
      await page.getByRole('heading', { name: 'Review backup restore' }).waitFor()
      await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
    }
    const download = async (tab = page) => {
      const [file] = await Promise.all([tab.waitForEvent('download'), button('Download backup', tab).click()])
      return payload(JSON.parse(fs.readFileSync(await file.path(), 'utf8')))
    }
    const old = backup('old', 1), next = backup('new', 2)
    const done = 'Restored 2 observations and 1 checklist.'
    await page.goto(origin + '/#data')
    await open(old)
    await button('Replace with this backup').click()
    await page.getByText('Restored 1 observation and 1 checklist.', { exact: true }).waitFor()
    const before = await download()
    assert.deepEqual(before, payload(old))

    await open(next)
    await page.evaluate(() => { window.abortTrailNoteRestore = true })
    await button('Replace with this backup').click()
    const error = page.getByRole('alert')
    await error.waitFor()
    const alertText = await error.innerText()
    assert.equal(alertText, 'Restore was interrupted. Your existing observations, photos, and checklists were not changed. To try again, select “Replace with this backup” below.')
    assert.equal(await page.getByText(done, { exact: true }).count(), 0)
    await page.waitForFunction(() => window.trailNoteAbortCount === 1)
    assert.deepEqual(await page.evaluate(() => window.trailNotePendingKeys), [
      null, 'new-bird-0', 'new-bird-1', null, 'new-list',
    ])
    assert.deepEqual(await download(), before)
    const readback = await context.newPage()
    readback.setDefaultTimeout(12_000)
    readback.on('pageerror', error => errors.push(error.message))
    await readback.goto(origin + '/#data')
    await readback.reload()
    assert.deepEqual(await download(readback), before)
    await readback.close()

    // Retry explicitly in the unchanged preview; never reopen or retry it automatically.
    assert.equal(await page.getByRole('heading', { name: 'Review backup restore' }).isVisible(), true)
    assert.equal(await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).isChecked(), true)
    await button('Replace with this backup').click()
    await page.getByText(done, { exact: true }).waitFor()
    assert.deepEqual(await download(), payload(next))
    await page.reload()
    assert.deepEqual(await download(), payload(next))
    assert.deepEqual(outside, [])
    assert.deepEqual(errors, [])
    console.log('PASS: after native transaction abort, the original rows, PNG bytes and archived checklist survived; an explicit retry in the same preview replaced both stores.')
    console.log('Visible abort message: ' + alertText)
  } finally { await browser.close() }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
