const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { chromium } = require('playwright')

const origin = 'http://localhost:4204'
const dist = path.resolve(__dirname, '../dist')
const smallPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwzQsFAAHsAQEMctWhAAAAAElFTkSuQmCC', 'base64')
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const open = async page => {
  await button(page, 'New observation').click()
  return page.getByRole('dialog', { name: 'New observation', exact: true })
}
async function populate(editor, species, notes, file, buffer) {
  await editor.getByRole('combobox', { name: 'Species' }).fill(species)
  await editor.getByLabel('Field notes').fill(notes)
  await editor.locator('input[type=file]').setInputFiles({ name: file, mimeType: 'image/png', buffer })
  await button(editor, 'Remove ' + file).waitFor()
}
async function download(page) {
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Data', exact: true }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download backup').click()])
  const { exportedAt, ...contents } = JSON.parse(fs.readFileSync(await file.path(), 'utf8'))
  assert.ok(exportedAt)
  return contents
}

async function run() {
  const profile = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-quota-'))
  let context
  const outside = [], errors = []
  async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROME_PATH, args: ['--disable-background-networking'],
      viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true,
    })
    await context.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { outside.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
  }
  try {
    await launch()
    async function newPage() {
      const tab = await context.newPage()
      tab.setDefaultTimeout(12_000)
      tab.on('pageerror', error => errors.push(error.message))
      await tab.goto(origin + '/#journal')
      return tab
    }
    let page = await newPage(), readback = await newPage()
    const old = await open(page)
    await populate(old, 'Grey Heron', 'Existing saved note', 'old.png', smallPng)
    await button(old, 'Save observation').click()
    await page.getByText('Existing saved note', { exact: true }).waitFor()
    const before = await download(readback)
    assert.equal(before.observations.length, 1)
    assert.equal(before.observations[0].photos[0].base64, smallPng.toString('base64'))

    await context.close()
    await launch()
    const control = context.pages()[0]
    const storage = await context.newCDPSession(control)
    const original = await storage.send('Storage.getUsageAndQuota', { origin })
    assert.ok(original.usage < 256 * 1024, 'fresh origin must be small')
    await storage.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 256 * 1024 })
    const capped = await storage.send('Storage.getUsageAndQuota', { origin })
    assert.equal(capped.quota, 256 * 1024)
    page = await newPage()
    readback = await newPage()

    // Encode deterministic pixel noise with the browser's PNG encoder. Do
    // not fake quota exceptions or allocate enough files to fill the device.
    const base64 = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 800
      const gc = canvas.getContext('2d'), image = gc.createImageData(800, 800)
      let rng = 123456789
      for (let i = 0; i < image.data.length; i += 4) {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5
        for (let j = 0; j < 3; j++) image.data[i + j] = (rng >>> (8 * j)) & 255
        image.data[i + 3] = 255
      }
      gc.putImageData(image, 0, 0)
      return canvas.toDataURL('image/png').split(',')[1]
    })
    const large = Buffer.from(base64, 'base64')
    assert.ok(large.length > 1024 * 1024 && large.length < 3 * 1024 * 1024)
    const draft = await open(page)
    await populate(draft, 'Common Kingfisher', 'Keep this draft and its photo', 'new.png', large)

    await button(draft, 'Save observation').click()
    const alert = draft.getByRole('alert')
    await alert.waitFor()
    const message = await alert.innerText()
    assert.match(message, /Observation not saved\. Your draft is still open\. Browser storage is full\./)
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'alert')
    assert.equal(await draft.getByLabel('Field notes').inputValue(), 'Keep this draft and its photo')
    assert.equal(await draft.getByRole('combobox', { name: 'Species' }).inputValue(), 'Common Kingfisher')
    await button(draft, 'Remove new.png').waitFor()
    await readback.reload()
    assert.deepEqual(await download(readback), before)

    await storage.send('Storage.overrideQuotaForOrigin', { origin })
    assert.ok((await storage.send('Storage.getUsageAndQuota', { origin })).quota > large.length)
    await button(draft, 'Save observation').click()
    await draft.waitFor({ state: 'hidden' })
    await readback.reload()
    const saved = await download(readback)
    assert.equal(saved.observations.length, 2)
    const inserted = saved.observations.find(row => row.species === 'Common Kingfisher')
    assert.equal(inserted.notes, 'Keep this draft and its photo')
    assert.equal(inserted.photos.length, 1)
    assert.equal(inserted.photos[0].base64, base64)
    assert.deepEqual(saved.observations.find(row => row.species === 'Grey Heron'), before.observations[0])
    assert.deepEqual(outside, [])
    assert.deepEqual(errors, [])
    console.log('PASS: native Chromium quota refusal kept the draft and original journal intact; retry saved one complete new observation.')
    console.log('Visible message: ' + message + '; PNG size: ' + large.length)
  } finally {
    await context?.close()
    fs.rmSync(profile, { recursive: true, force: true })
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
