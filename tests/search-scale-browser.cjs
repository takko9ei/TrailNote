// Run against the production build: npm run build && node tests/search-scale-browser.cjs.
// Timings are informational; assertions check result correctness, not host speed.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const dist = path.resolve(__dirname, '../dist')
const origin = 'http://localhost:4267'
const total = 10_000
const note = '青蘆湿原 — 鳴き声を聞いた。 Caméra déjà prête; 褐色羽翅; un vol régulier vers la rive. '.repeat(12)
const timestamp = '2026-05-01T00:00:00.000Z'

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(15_000)
    const external = [], errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route(/^https?:\/\//, route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { external.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      return file.startsWith(dist + path.sep) && fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort()
    })
    await page.goto(origin)
    await page.getByRole('heading', { name: /Every journal starts/ }).waitFor()
    // Seed only the new temporary browser profile. No existing journal is used.
    await page.evaluate(({ total, note, timestamp }) => new Promise((resolve, reject) => {
      const request = indexedDB.open('trailnote-journal')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('observations', 'readwrite')
        const store = tx.objectStore('observations')
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
        for (let i = 0; i < total; i++) {
          const species = i === 42 ? 'カワセミ' : i % 2 ? 'Grey Heron' : 'Common Kingfisher'
          store.add({ id: 'perf-fixture-' + i, species,
            place: 'Synthetic Marsh ' + (i % 30), observedAt: timestamp, updatedAt: timestamp, count: 1,
            notes: note + (i === 42 ? ' Unique anchor ' : ''), photos: [] })
        }
      }
    }), { total, note, timestamp })
    await page.reload()
    const count = n => page.locator('.journal-count').filter({ hasText: new RegExp('^' + n + (n === 1 ? ' entry' : ' entries') + '$') }).waitFor()
    await count(total)
    await page.evaluate(() => {
      window.searchTasks = []
      new PerformanceObserver(list => window.searchTasks.push(...list.getEntries().map(entry => entry.duration))).observe({ type: 'longtask' })
    })
    const search = page.getByRole('searchbox')
    const steps = []
    for (const text of ['g', 'gr', 'gre', 'grey', 'grey heron', 'unique anchor', '']) {
      const start = performance.now()
      await search.fill(text)
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      steps.push({ text, ms: Math.round(performance.now() - start) })
      if (text === 'grey heron') await count(5000)
      if (text === 'unique anchor') await count(1)
      if (!text) await count(total)
    }
    const longTasks = await page.evaluate(() => window.searchTasks)
    await search.fill('kingfisher 普通翠鸟 camera déjà 青蘆湿原 unique anchor')
    await count(1)
    await page.getByRole('button', { name: 'カワセミ', exact: true }).click()
    await page.getByLabel('Field notes').fill('Revised field marker; façade; チョウゲンボウ')
    await page.getByRole('button', { name: 'Save observation' }).click()
    await count(0)
    await search.fill('facade チョウゲンボウ')
    await count(1)
    await search.fill('')
    await count(total)
    assert.equal(await page.getByRole('article').count(), 24)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    console.log(JSON.stringify({ observations: total, noteChars: note.length, steps, longTasks }, null, 2))
  } finally {
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
