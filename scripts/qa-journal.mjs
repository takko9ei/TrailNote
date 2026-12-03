// Use a Playwright installation with Chromium, or point PLAYWRIGHT_MODULE at a
// separately installed copy of Playwright's index.mjs. Run against Vite preview.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright')
const app = new URL(process.env.TRAILNOTE_URL || 'http://127.0.0.1:4173')
const out = process.env.QA_SCREENSHOT_DIR
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNQyXIDAAGKANWcRZH9AAAAAElFTkSuQmCC', 'base64')
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
if (out) await mkdir(out, { recursive: true })
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport })
    try {
      const page = await context.newPage()
      const external = [], errors = []
      page.on('request', request => {
        const u = new URL(request.url())
        if (/^https?:$/.test(u.protocol) && u.origin !== app.origin) external.push(u.origin)
      })
      page.on('pageerror', error => errors.push(error.message))
      const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
      const journal = page.getByRole('searchbox', { name: 'Search observations' })
      await page.goto(app.href)
      await button('Add a sighting').waitFor()
      await button('Try sample entries').click()
      await button('Common Kingfisher').waitFor()
      assert.match(await page.getByRole('region', {name:'Personal journal at a glance'}).innerText(), /0\s+Observations/)
      await button('Remove samples').click()
      await button('Add a sighting').waitFor()
      await button('New observation').click()
      const editor = page.getByRole('dialog')
      const species = editor.getByRole('combobox', {name:'Species'})
      await species.fill('カワセミ')
      await species.press('ArrowDown')
      await species.press('Enter')
      assert.equal(await species.inputValue(), 'Common Kingfisher')
      await editor.getByLabel('Place', { exact: true }).fill('Synthetic Trail')
      await editor.getByLabel('Count').fill('2')
      await editor.getByLabel('Field notes').fill('Fictional test notes')
      await editor.locator('summary').click()
      await editor.getByLabel('Latitude').fill('0')
      await button('Save observation', editor).click()
      assert.match(await editor.getByRole('alert').innerText(), /both latitude and longitude/i)
      await editor.getByLabel('Longitude').fill('0')
      await editor.locator('input[type=file]').setInputFiles({name:'sighting.png', mimeType:'image/png', buffer:png})
      await button('Save observation', editor).click()
      await editor.waitFor({ state:'hidden' })
      await button('Common Kingfisher').waitFor()
      await page.reload()
      await button('Common Kingfisher').click()
      assert.equal(await editor.getByLabel('Place', { exact: true }).inputValue(), 'Synthetic Trail')
      assert.equal(await editor.getByLabel('Latitude').inputValue(), '0')
      const photo = editor.getByAltText('sighting.png')
      await photo.waitFor()
      assert.ok(await photo.evaluate(img => img.decode().then(() => img.naturalWidth === 1)), 'persisted photo must decode')
      await editor.getByLabel('Place', { exact: true }).fill('Discard this unsaved edit')
      await button('Cancel', editor).click()
      await button('Keep editing', editor).click()
      await editor.getByLabel('Place', { exact: true }).fill('Updated Trail')
      await button('Save observation', editor).click()
      await editor.waitFor({state:'hidden'})
      await journal.fill('updated trail')
      await button('Common Kingfisher').waitFor()
      await journal.fill('does not exist')
      await page.getByRole('heading', {name:'Nothing in this patch'}).waitFor()
      await button('Clear search').click()
      await button('Common Kingfisher').waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no page-level horizontal overflow')
      if (out) await page.screenshot({path:resolve(out, `journal-${viewport.width}.png`),fullPage:true})
      await button('Common Kingfisher').click()
      await button('Delete', editor).click()
      await button('Keep observation', editor).click()
      await button('Delete', editor).click()
      await button('Delete observation', editor).click()
      await editor.waitFor({ state:'hidden' })
      await page.reload()
      await button('Add a sighting').waitFor()
      assert.deepEqual(errors, [], 'no uncaught page errors')
      assert.deepEqual(external, [], 'core journal must not make third-party requests')
      console.log(`PASS ${viewport.width}px: sample isolation, keyboard species select, validation, create/edit/delete, photo reload, no horizontal overflow, no external traffic`)
    } finally { await context.close() }
  }
} finally { await browser.close() }
