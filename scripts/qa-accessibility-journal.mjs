// Run after npm run build. Without TRAILNOTE_URL, serves the build locally.
// Requires Playwright/Chromium. Accepts PLAYWRIGHT_MODULE, CHROME_PATH,
// and TRAILNOTE_URL; opens isolated profiles with synthetic data only.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright')
const local = process.env.TRAILNOTE_URL ? undefined : await (await import('vite')).preview({
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
})
const app = new URL(process.env.TRAILNOTE_URL || local.resolvedUrls.local[0])
let browser

function observe(page) {
  const problems = [], outside = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('request', request => {
    const {protocol, origin} = new URL(request.url())
    if (/^https?:$/.test(protocol) && origin !== app.origin) outside.push(origin)
  })
  return () => { assert.deepEqual(problems, []); assert.deepEqual(outside, []) }
}
const button = (page, name) => page.getByRole('button', {name, exact: true})
const heading = (page, name) => page.getByRole('heading', {name, exact: true})

async function tabTo(page, locator, label, max = 35) {
  for (let i = 0; i <= max; i++) {
    if (await locator.count() === 1 && await locator.evaluate(el => el === document.activeElement)) return
    if (i < max) await page.keyboard.press('Tab')
  }
  throw new Error(`Could not reach ${label} with Tab.`)
}
async function enter(page, locator, label) {
  await tabTo(page, locator, label)
  await page.keyboard.press('Enter')
}
async function exactlyFocused(locator) {
  assert.equal(await locator.evaluate(el => el === document.activeElement), true)
}
async function noOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('dialog[open]')].every(dialog => dialog.scrollWidth <= dialog.clientWidth)))
}
async function checkModalFocus(page, locator) {
  const wrapper = await locator.elementHandle()
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press(i % 2 ? 'Tab' : 'Shift+Tab')
    assert.ok(await page.evaluate(dialog =>
      dialog.contains(document.activeElement) || document.activeElement === document.body, wrapper), 'focus escaped the active confirmation')
  }
}
async function keyboardProfile(width) {
  const page = await browser.newPage({ viewport: {width, height: 800}, timezoneId: 'Asia/Tokyo' })
  try {
    page.setDefaultTimeout(7500)
    const verify = observe(page)
    await page.goto(app.href)
    const add = button(page, 'New observation')
    await add.waitFor()
    await noOverflow(page)
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link',{name:'Skip to content'})
    await exactlyFocused(skip)
    await page.keyboard.press('Enter')
    await exactlyFocused(page.getByRole('main'))
    await enter(page, add, 'new observation')
    const editor = page.getByRole('dialog', {name: 'New observation'})
    await editor.waitFor()
    const species = editor.getByRole('combobox', {name:'Species'})
    await exactlyFocused(species)
    await page.keyboard.type('Kingfisher')
    assert.equal(await species.getAttribute('aria-expanded'), 'true')
    await page.keyboard.press('ArrowDown')
    assert.ok(await species.getAttribute('aria-activedescendant'))
    await page.keyboard.press('Escape')
    assert.equal(await species.getAttribute('aria-expanded'), 'false')
    await exactlyFocused(species)
    await page.keyboard.press('Escape')
    const discard = page.getByRole('alertdialog', {name:'Discard unsaved changes?'})
    await discard.waitFor()
    const keep = button(discard, 'Keep editing')
    await exactlyFocused(keep)
    await noOverflow(page)
    await checkModalFocus(page, discard)
    await page.keyboard.press('Escape')
    await discard.waitFor({state:'hidden'})
    await exactlyFocused(species)
    assert.equal(await species.inputValue(), 'Kingfisher')
    await page.keyboard.press('Escape')
    await discard.waitFor()
    await enter(page, button(discard,'Discard'), 'discard changed draft')
    await editor.waitFor({state:'hidden'})
    // Wait for the explicit return after unmount; a Tab here changes focus.
    await page.waitForFunction(() => document.activeElement === document.querySelector('button.top-add'))
    await exactlyFocused(add)

    const emptyAdd = button(page, 'Add a sighting')
    await enter(page, emptyAdd, 'empty journal add')
    await editor.waitFor()
    await exactlyFocused(species)
    await page.keyboard.type('A discarded note')
    await page.keyboard.press('Escape')
    await discard.waitFor()
    await enter(page, button(discard,'Discard'), 'discard from the alternate add button')
    await editor.waitFor({state:'hidden'})
    const alternateTrigger = await emptyAdd.elementHandle()
    await page.waitForFunction(target => document.activeElement === target, alternateTrigger)
    await exactlyFocused(emptyAdd)

    // Reverse tab navigation after focus return still reaches the Add control.
    for (let i = 0; i < 15 && !await add.evaluate(el => document.activeElement === el); i++) await page.keyboard.press('Shift+Tab')
    await exactlyFocused(add)
    await page.keyboard.press('Enter')
    await editor.waitFor()
    await exactlyFocused(species)
    await page.keyboard.type('Kingfisher')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    assert.equal(await species.inputValue(), 'Common Kingfisher')
    await enter(page, button(editor,'Save observation'), 'save observation')
    const saved = button(page,'Common Kingfisher')
    await saved.waitFor()
    const search = page.getByRole('searchbox', {name:'Search observations'})
    await tabTo(page, search, 'journal search')
    await page.keyboard.type('no matching entry')
    await heading(page,'Nothing in this patch').waitFor()
    await enter(page, button(page,'Clear search'), 'clear journal search')
    await exactlyFocused(search)
    await enter(page, saved, 'existing observation')
    const edit = page.getByRole('dialog', {name:'Edit observation'})
    await edit.waitFor()
    await enter(page, button(edit,'Delete'), 'ask for delete')
    const deletion = page.getByRole('alertdialog', {name:'Permanently delete this observation and its photos?'})
    await deletion.waitFor()
    await exactlyFocused(button(deletion,'Keep observation'))
    await page.keyboard.press('Escape')
    await deletion.waitFor({state:'hidden'})
    await exactlyFocused(button(edit,'Delete'))
    await enter(page, button(edit,'Delete'), 'reopen delete confirmation')
    await enter(page, button(deletion,'Delete observation'), 'confirm delete')
    await edit.waitFor({state:'hidden'})
    // The editor restores focus on the next animation frame after unmount.
    await page.waitForFunction(() => document.activeElement === document.querySelector('button.top-add'))
    await exactlyFocused(add)
    assert.equal(await saved.count(), 0)
    for (const name of ['Map', 'Checklists', 'Stats', 'Data', 'Journal']) {
      const tab = page.getByRole('navigation', {name:'Workspace'}).getByRole('link', {name, exact:true})
      await enter(page, tab, name + ' navigation')
      await page.waitForFunction(label =>
        [...document.querySelectorAll('nav a[aria-current="page"]')].some(el => el.getAttribute('href') === '#' + label), ({Map:'map',Checklists:'lists',Stats:'stats',Data:'data',Journal:'journal'})[name])
      await noOverflow(page)
    }
    verify()
    console.log(`PASS keyboard ${width}px: skip link, species, modal focus/escape, cancel/delete, search, workspace navigation`)
  } finally { await page.close() }
}

async function deniedStorage() {
  const page = await browser.newPage({ viewport: {width: 390, height: 800} })
  try {
    page.setDefaultTimeout(7500)
    const verify = observe(page)
    await page.addInitScript(() => {
      window.trailQaDenied = true
      const open = IDBFactory.prototype.open
      IDBFactory.prototype.open = function (...args) {
        if (window.trailQaDenied) throw new DOMException('Fixture denies access', 'SecurityError')
        return open.apply(this, args)
      }
    })
    await page.goto(new URL('#stats', app).href)
    const warning = page.getByRole('alert')
    await warning.waitFor()
    assert.match(await warning.innerText(), /Local storage is unavailable/)
    assert.equal(await button(page, 'New observation').isEnabled(), false)
    assert.equal(await page.getByText('Stored on this device',{exact:true}).count(), 0)
    assert.equal(await page.getByRole('region',{name:/Personal journal/}).count(), 0)
    await page.evaluate(() => { window.trailQaDenied = false })
    await button(warning, 'Retry local storage').click()
    await warning.waitFor({state:'hidden'})
    await page.getByText('Stored on this device',{exact:true}).waitFor()
    assert.equal(await button(page,'New observation').isEnabled(), true)
    verify()
    console.log('PASS denied IndexedDB: notice across views, no false storage claim, retry recovers')
  } finally { await page.close() }
}

async function failingWrites() {
  const page = await browser.newPage({ viewport: {width:390,height:800} })
  try {
    page.setDefaultTimeout(7500)
    const verify = observe(page)
    await page.addInitScript(() => {
      const remove = IDBObjectStore.prototype.delete
      for (const method of ['add', 'put']) {
        const write = IDBObjectStore.prototype[method]
        IDBObjectStore.prototype[method] = function (...args) {
          if (this.name === 'observations' && window.trailQaFail === 'quota') throw new DOMException('Quota fixture', 'QuotaExceededError')
          const request = write.apply(this, args)
          if (this.name === 'observations' && window.trailQaFail === 'abort') this.transaction.abort()
          return request
        }
      }
      IDBObjectStore.prototype.delete = function (...args) {
        const request = remove.apply(this, args)
        if (this.name === 'observations' && window.trailQaFail === 'delete') this.transaction.abort()
        return request
      }
    })
    await page.goto(app.href)
    await button(page,'New observation').click()
    const editor=page.getByRole('dialog', {name:'New observation'})
    const species=editor.getByRole('combobox', {name:'Species'})
    await species.fill('Fictional quota test')
    await editor.getByLabel('Field notes').fill('Draft should remain after an aborted write')
    await page.evaluate(() => { window.trailQaFail = 'quota' })
    await button(editor,'Save observation').click()
    const failure=editor.getByRole('alert')
    await failure.waitFor()
    assert.match(await failure.innerText(),/Observation not saved.*storage is full/)
    await exactlyFocused(failure)
    assert.equal(await species.inputValue(),'Fictional quota test')
    assert.equal(await page.getByText('Observation saved.',{exact:true}).count(),0)
    await page.evaluate(() => { window.trailQaFail = 'abort' })
    await button(editor,'Save observation').click()
    await failure.waitFor()
    assert.match(await failure.innerText(), /Observation not saved.*could not finish/)
    assert.equal(await editor.getByLabel('Field notes').inputValue(), 'Draft should remain after an aborted write')
    assert.equal(await page.getByText('Observation saved.',{exact:true}).count(),0)
    await page.evaluate(() => { delete window.trailQaFail })
    await button(editor,'Save observation').click()
    await editor.waitFor({state:'hidden'})
    const observation=button(page,'Fictional quota test')
    await observation.click()
    const edit=page.getByRole('dialog', {name:'Edit observation'})
    await edit.getByLabel('Field notes').fill('A rejected replacement note')
    await page.evaluate(() => { window.trailQaFail = 'quota' })
    await button(edit,'Save observation').click()
    await edit.getByRole('alert').waitFor()
    assert.match(await edit.getByRole('alert').innerText(), /Observation not saved/)
    await button(edit,'Close editor').click()
    await button(page.getByRole('alertdialog', {name:'Discard unsaved changes?'}), 'Discard').click()
    await edit.waitFor({state:'hidden'})
    await observation.click()
    assert.equal(await edit.getByLabel('Field notes').inputValue(), 'Draft should remain after an aborted write')
    await button(edit,'Delete').click()
    const prompt=page.getByRole('alertdialog')
    await page.evaluate(() => { window.trailQaFail='delete' })
    await button(prompt,'Delete observation').click()
    await prompt.getByRole('alert').waitFor()
    assert.match(await prompt.getByRole('alert').innerText(), /Observation not deleted/)
    await button(prompt,'Keep observation').click()
    await button(edit,'Close editor').click()
    await page.reload()
    await observation.waitFor()
    assert.equal(await observation.count(),1)
    verify()
    console.log('PASS storage write failures: quota and transaction abort retain draft, no false success, retry saves once, aborted deletion retains record')
  } finally { await page.close() }
}
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  for (const width of [320,390,1440]) await keyboardProfile(width)
  await deniedStorage()
  await failingWrites()
} finally {
  try { await browser?.close() }
  finally { await local?.close() }
}
