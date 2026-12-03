// Synthetic photos only: valid PNG/HEIC and intentionally malformed input.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { chromium, firefox, webkit } = require('playwright')
const engines = new Map(Object.entries({ chromium, firefox, webkit }))
const engine = (process.env.TRAIL_BROWSER ?? 'chromium').trim().toLowerCase()

const origin = 'http://localhost:4195'
const dist = path.resolve(__dirname, '../dist')
const png = {
  name: '原本-river.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwzQsFAAHsAQEMctWhAAAAAElFTkSuQmCC', 'base64'),
}
const undecodable = {
  name: 'deliberately-undecodable.heic', mimeType: 'image/heic',
  buffer: Buffer.from([0, 1, 2, 3, 255, 127, 0, 17]),
}
// Authored geometric 32×24 fixture encoded and independently decoded using Pillow-heif.
// Base64 keeps the tested bytes reproducible without a runtime encoder dependency.
const heic = {
  name: 'field-original.heic', mimeType: 'image/heic',
  buffer: Buffer.from('AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAXxtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoAABAAAAAAAAAMIAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/GlwcnAAAADcaXBjbwAAAHVodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQApQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqrprm4CGgwIAAAAyAAAADAIRiAAEABkQBwXPBiQAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAABAAAAAQAAAAChjbGFwAAAAIAAAAAEAAAAYAAAAAf///+AAAAAC////2AAAAAIAAAAQcGl4aQAAAAADCAgIAAAAGGlwbWEAAAAAAAAAAQABBYECAwWEAAAAym1kYXQAAAC+KAGvBPIIngcGgO20G5ygjinlT7oC/LkOZCdaQzC9PL7lJBE/hp//O+7NB8dJgtNYH/2qpq+lP2SilnoadxMo4wGtZM5DUX0y/x5gGt/166ByTFFrU3Nj1V0oojwJWFUqAv7t/gXA+lYarpHO500EHA4vW3xELoZW+2FVFC4FTC0tUH7EbUXPbOUSBCopbfJk6Zxwn9j3obhcB8b++HQgjsexaBQw8jtegDdGkl7YvEBoNtVZWc9C0D5GFXvbPA==', 'base64'),
}
const fallback = 'This browser cannot display this photo. You can still download the original.'

async function downloadMatches(page, dialog, original) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('link', { name: 'Download original', exact: true }).click(),
  ])
  assert.equal(download.suggestedFilename(), original.name)
  assert.deepEqual(fs.readFileSync(await download.path()), original.buffer)
}

async function run() {
  const type = engines.get(engine)
  if (!type) throw new Error('Choose chromium, firefox, or webkit for TRAIL_BROWSER.')
  const executablePath = process.env.TRAIL_BROWSER_PATH || (engine === 'chromium' ? process.env.CHROME_PATH : undefined)
  const options = {
    acceptDownloads: true, serviceWorkers: 'block', viewport: { width: 390, height: 844 },
    ...(engine === 'firefox' ? {} : { isMobile: true, hasTouch: true }),
  }
  let browser, context, profile
  try {
    if (engine === 'webkit') {
      profile = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-photo-webkit-'))
      context = await type.launchPersistentContext(profile, { ...options, executablePath })
    } else {
      browser = await type.launch({
        executablePath,
        ...(engine === 'chromium' ? { args: ['--disable-background-networking'] } : {}),
      })
      context = await browser.newContext(options)
    }
    const outside = [], errors = []
    await context.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { if (/^https?:$/.test(url.protocol)) outside.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })

    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    page.on('pageerror', error => errors.push(error.message))
    const preview = page.getByRole('dialog', { name: 'Photo preview', exact: true })
    const opener = (scope, file) => scope.getByRole('button', { name: 'Preview photo: ' + file.name, exact: true })
    async function openedBy(button) {
      await button.press('Enter')
      await preview.waitFor()
      assert.equal(await preview.evaluate(dialog => dialog.contains(document.activeElement)), true)
    }
    async function closedTo(button, close) {
      await close()
      await preview.waitFor({ state: 'hidden' })
      await page.waitForFunction(name => document.activeElement?.getAttribute('aria-label') === name, await button.getAttribute('aria-label'))
      assert.equal(await button.evaluate(element => element === document.activeElement), true)
    }
    async function assertFits(width) {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      const bounds = await preview.boundingBox()
      assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= width + 1, 'Dialog fits ' + width + 'px')
    }

    await page.goto(origin)
    await page.getByRole('heading', { name: /Every journal starts/ }).waitFor()
    await page.getByRole('button', { name: 'New observation', exact: true }).click()
    const newEditor = page.getByRole('dialog', { name: 'New observation', exact: true })
    await newEditor.getByRole('combobox', { name: 'Species' }).fill('Common Kingfisher')
    await newEditor.locator('input[type=file]').setInputFiles([png, undecodable, heic])
    await newEditor.getByRole('button', { name: 'Save observation' }).click()
    await newEditor.waitFor({ state: 'hidden' })
    await page.reload()

    const card = page.getByRole('article').filter({ has: page.getByRole('button', { name: 'Common Kingfisher', exact: true }) })
    const journalButton = opener(card, png)
    await openedBy(journalButton)
    await page.waitForFunction(() => {
      const image = document.querySelector('dialog.photo-preview[open] img')
      return image?.complete && image.naturalWidth === 1 && image.naturalHeight === 1
    })
    await assertFits(390)
    await downloadMatches(page, preview, png)
    await closedTo(journalButton, () => page.keyboard.press('Escape'))

    await card.getByRole('button', { name: 'Common Kingfisher', exact: true }).press('Enter')
    const editor = page.getByRole('dialog', { name: 'Edit observation', exact: true })
    await editor.waitFor()
    const notes = editor.getByLabel('Field notes')
    await notes.fill('Unsaved draft survives nested photo preview')
    const corruptButton = opener(editor, undecodable)
    await page.setViewportSize({ width: 320, height: 720 })
    await openedBy(corruptButton)
    await preview.getByText(fallback, { exact: true }).waitFor()
    await assertFits(320)
    await downloadMatches(page, preview, undecodable)
    await closedTo(corruptButton, () => page.keyboard.press('Escape'))
    await editor.waitFor()
    assert.equal(await notes.inputValue(), 'Unsaved draft survives nested photo preview')

    const heicButton = opener(editor, heic)
    await openedBy(heicButton)
    const heicResult = await page.waitForFunction(text => {
      const modal = document.querySelector('dialog.photo-preview[open]')
      const image = modal?.querySelector('img')
      if (image?.naturalWidth === 32 && image.naturalHeight === 24) return 'decoded'
      if (modal?.textContent.includes(text)) return 'original download fallback'
      return false
    }, fallback)
    await downloadMatches(page, preview, heic)
    await closedTo(heicButton, () => preview.getByRole('button', { name: 'Close photo preview' }).click())
    assert.equal(await notes.inputValue(), 'Unsaved draft survives nested photo preview')
    assert.deepEqual(errors, [])
    assert.deepEqual(outside, [])
    console.log('Photo browser passed (' + engine + '): 320/390px, keyboard, focus return, draft preservation, exact PNG and HEIC downloads; valid HEIC used ' + await heicResult.jsonValue() + '.')
  } finally {
    try { await context?.close() }
    finally {
      try { await browser?.close() }
      finally { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2 }) }
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })

