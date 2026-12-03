const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

const origin = 'http://localhost:4196'
const dist = path.resolve(__dirname, '../dist')
const actionName = 'Request storage protection'
const modes = ['grant', 'deny', 'throw', 'unavailable', 'native']

function instrument(mode) {
  const calls = { persisted: 0, persist: 0, activation: [] }
  window.storageCalls = calls
  const storage = navigator.storage
  const nativePersisted = storage?.persisted?.bind(storage)
  if (mode === 'unavailable') {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined })
    return
  }
  if (!storage) throw new Error('Expected a secure Chromium context with StorageManager')
  let granted = false
  Object.defineProperty(storage, 'persisted', { configurable: true, value: async () => {
    calls.persisted++
    if (mode === 'native') {
      if (!nativePersisted) throw new Error('StorageManager.persisted unavailable')
      return nativePersisted()
    }
    return granted
  } })
  Object.defineProperty(storage, 'persist', { configurable: true, value: async () => {
    calls.persist++
    calls.activation.push(navigator.userActivation.isActive)
    if (mode === 'throw' || mode === 'native') throw new Error('Synthetic persistence rejection')
    granted = mode === 'grant'
    return granted
  } })
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.TRAIL_BROWSER_PATH || process.env.CHROME_PATH,
    args: ['--disable-background-networking'],
  })
  const outside = [], errors = []
  try {
    for (const mode of modes) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true, serviceWorkers: 'block',
      })
      try {
        await context.addInitScript(instrument, mode)
        await context.route(/^https?:\/\//, async route => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) { outside.push(url.href); return route.abort() }
          const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
          if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
          return route.fulfill({ path: file })
        })
        const page = await context.newPage()
        page.setDefaultTimeout(12_000)
        page.on('pageerror', error => errors.push(mode + ': ' + error.message))
        await page.goto(origin)
        await page.getByRole('heading', { name: /Every journal starts/ }).waitFor()
        const calls = () => page.evaluate(() => window.storageCalls)
        const nav = name => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()
        const section = page.getByRole('region', { name: 'Device storage' })
        const action = section.getByRole('button', { name: actionName, exact: true })
        const status = text => section.getByRole('status').filter({ hasText: text }).waitFor()

        assert.equal((await calls()).persist, 0, mode + ': opening Journal must not request')
        await nav('Data')
        if (mode === 'unavailable') {
          await status('Storage protection unavailable')
          assert.equal(await action.count(), 0)
        } else if (mode === 'native') {
          const realResult = await page.evaluate(async () => {
            try { return await StorageManager.prototype.persisted.call(navigator.storage) }
            catch { return undefined }
          })
          await status(realResult === undefined ? 'Storage protection unknown' :
            realResult ? 'Persistent storage' : 'Default storage')
          assert.ok((await calls()).persisted > 0)
        } else {
          await status('Default storage')
          assert.ok((await calls()).persisted > 0)
        }
        assert.equal((await calls()).persist, 0, mode + ': opening Data must not request')

        async function downloadBackup() {
          const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.getByRole('button', { name: 'Download backup', exact: true }).click(),
          ])
          const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'))
          assert.equal(backup.format, 'trailnote-backup')
          return backup
        }
        if (mode === 'grant') {
          assert.deepEqual((await downloadBackup()).observations, [])
          assert.equal((await calls()).persist, 0, 'downloading must not request persistence')
        }

        const shouldRequest = ['grant', 'deny', 'throw'].includes(mode)
        if (shouldRequest) {
          await action.press('Enter')
          if (mode === 'grant') {
            await status('Persistent storage')
            assert.equal(await action.getAttribute('aria-disabled'), 'true')
          } else if (mode === 'deny') {
            await section.getByText('Your browser did not grant persistent storage.', { exact: true }).waitFor()
          } else {
            await section.getByText('TrailNote could not request persistent storage. You can still download a backup.', { exact: true }).waitFor()
          }
          const request = await calls()
          assert.equal(request.persist, 1, mode)
          assert.deepEqual(request.activation, [true], mode + ': request must have a real gesture')
        }

        await nav('Journal')
        await page.getByRole('button', { name: 'New observation', exact: true }).click()
        const editor = page.getByRole('dialog', { name: 'New observation', exact: true })
        await editor.getByRole('combobox', { name: 'Species' }).fill('Common Kingfisher')
        const note = 'Durability browser test: ' + mode
        await editor.getByLabel('Field notes').fill(note)
        await editor.getByRole('button', { name: 'Save observation', exact: true }).click()
        await page.getByText(note, { exact: true }).waitFor()

        await nav('Data')
        const backup = await downloadBackup()
        assert.equal(backup.observations.length, 1, mode)
        assert.equal(backup.observations[0].notes, note)
        assert.equal((await calls()).persist, Number(shouldRequest), mode + ': no implicit retry')
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)

        await nav('Journal')
        await page.reload()
        await page.getByText(note, { exact: true }).waitFor()
        assert.equal((await calls()).persist, 0, mode + ': reload must not request')
      } finally { await context.close() }
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(outside, [])
    console.log('Durability browser passed (chromium): explicit gesture only; grant, deny, rejection, unavailable and native persisted() read; writes, reload and backup work at 390px without outside requests.')
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })

