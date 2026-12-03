/* Playwright soak against production. Fixtures and coordinates are synthetic. */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { createHash } = require('node:crypto')
const { deflateSync } = require('node:zlib')
const { createServer } = require('node:http')
const { chromium } = require('playwright')
const path = require('node:path')
const dist = path.resolve(__dirname, '../dist')
const count = 1536
const taxa = ['Common Kingfisher', '北红尾鸲', 'ツバメ', 'Mésange bleue', '鳥 🐦', 'Fauvette à tête noire']
const places = ['青蘆湿原', 'Étang des Saules', '梧桐溪', '風見林道', 'Reserva Ñandú', 'Synthetic fen']
const date = '2026-01-01T00:00:00.000Z'
const elapsedMs = {}

function pngChunk(type, bytes) {
  const body = Buffer.concat([Buffer.from(type), bytes])
  const len = Buffer.alloc(4), crcOut = Buffer.alloc(4)
  len.writeUInt32BE(bytes.length)
  let crc = 0xffffffff
  for (const byte of body) {
    crc ^= byte
    for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  crcOut.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
  return Buffer.concat([len, body, crcOut])
}

function photo(seed) {
  const size = 192, stride = size * 3 + 1
  const header = Buffer.alloc(13), scanlines = Buffer.alloc(size * stride)
  header.writeUInt32BE(size); header.writeUInt32BE(size, 4)
  header[8] = 8; header[9] = 2
  for (let i = 0; i < scanlines.length; i++) {
    if (!(i % stride)) continue
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
    scanlines[i] = seed & 255
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines)), pngChunk('IEND', Buffer.alloc(0)),
  ])
}

function fixture() {
  const pictures = Array.from({ length: 36 }, (_, i) => photo(904 + i))
  const observations = Array.from({ length: count }, (_, i) => {
    const observedAt = new Date(Date.UTC(2020 + i % 6, Math.floor(i / 6) % 12, i % 25 + 1, 12, i % 60)).toISOString()
    return {
      id: 'scale-observation-' + i, species: taxa[Math.floor(i / 6) % taxa.length],
      place: places[(i + Math.floor(i / 17)) % places.length], count: i % 15 + 1, observedAt, updatedAt: observedAt,
      notes: i ? '曇り、微風。Caméra prêtée; field check #' + i + '.' : 'Unique archive anchor 芦原🦉',
      ...(i % 4 ? {} : { coordinates: { lat: 34 + (i % 96) / 32, lng: 137 + (i % 93) / 30 } }),
      photos: i >= 24 ? [] : Array.from({ length: 2 }, (_, j) => ({
        id: 'scale-photo-' + (2 * i + j), name: ['原本-épreuve', i, j].join('-') + '.png',
        mime: 'image/png', base64: pictures[(2 * i + j) % pictures.length].toString('base64'),
      })),
    }
  })
  const checklists = Array.from({ length: 8 }, (_, i) => ({
    id: 'scale-list-' + i, name: '観察リスト Étang ' + i, archived: i >= 5, createdAt: date, updatedAt: date,
    items: taxa.map((species, j) => ({ id: ['scale-item', i, j].join('-'), species, completed: (i + j) % 2 === 0 })),
  }))
  return { format: 'trailnote-backup', version: 1, exportedAt: date, observations, checklists }
}

function verifyArchive(bytes, expected) {
  const actual = JSON.parse(bytes)
  const sort = rows => [...rows].sort((a, b) => a.id.localeCompare(b.id))
  assert.ok(Number.isFinite(Date.parse(actual.exportedAt)))
  // Comparing the complete canonical Base64 strings verifies the exact bytes, not just metadata.
  assert.deepEqual({ ...actual, exportedAt: date, observations: sort(actual.observations), checklists: sort(actual.checklists) },
    { ...expected, observations: sort(expected.observations), checklists: sort(expected.checklists) })
}

const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname
    const target = path.resolve(dist, '.' + (name === '/' ? '/index.html' : name))
    if (!target.startsWith(dist + path.sep)) throw new Error('Not in dist')
    const body = await fs.readFile(target)
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream' }).end(body)
  } catch { res.writeHead(404).end() }
})

async function timed(label, action) {
  const start = performance.now()
  const result = await action()
  elapsedMs[label] = Math.round(performance.now() - start)
  return result
}

const nav = (page, name) => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()
const journalCount = (page, n) => page.locator('.journal-count').filter({ hasText: new RegExp('^' + n + (n === 1 ? ' entry' : ' entries') + '$') }).waitFor()

async function run() {
  const expected = fixture()
  const original = Buffer.from(JSON.stringify(expected))
  const photos = expected.observations.flatMap(row => row.photos.map(p => Buffer.from(p.base64, 'base64')))
  assert.equal(photos.length, 48)
  assert.equal(new Set(photos.map(p => createHash('sha256').update(p).digest('hex'))).size, 36)
  const renderedArticles = [], renderedMapRows = [], errors = [], external = []
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.TRAIL_BROWSER_PATH || process.env.CHROME_PATH,
      args: ['--disable-background-networking', '--no-proxy-server'],
    })
    let input = original
    for (const label of ['first', 'second']) {
      const mobile = label === 'second'
      const context = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 940 },
        isMobile: mobile, hasTouch: mobile, acceptDownloads: true, timezoneId: 'Asia/Tokyo',
      })
      context.on('request', request => {
        const url = request.url()
        if (/^https?:/.test(url) && new URL(url).origin !== origin) external.push(url)
      })
      try {
        const page = await context.newPage()
        page.setDefaultTimeout(20_000)
        page.on('pageerror', e => errors.push(e.message))
        await page.goto(origin)
        await page.getByRole('heading', { name: /Every journal starts/ }).waitFor()
        await nav(page, 'Data')
        await timed(label + 'Preview', async () => {
          await page.getByLabel('Open backup').setInputFiles({ name: 'scale.json', mimeType: 'application/json', buffer: input })
          await page.getByRole('heading', { name: 'Review backup restore' }).waitFor()
        })
        assert.match(await page.locator('.tn-data-preview-stats').innerText(), /1536 observations\s+48 original photos\s+8 checklists/)
        const replace = page.getByRole('button', { name: 'Replace with this backup' })
        assert.equal(await replace.isEnabled(), false)
        await page.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
        await timed(label + 'Restore', async () => {
          await replace.click()
          await page.getByText('Restored 1536 observations and 8 checklists.', { exact: true }).waitFor()
        })
        await timed(label + 'Journal', async () => {
          await nav(page, 'Journal')
          await journalCount(page, count)
          assert.match(await page.getByRole('region', { name: 'Personal journal at a glance' }).innerText(), /1536\s+Observations/)
          const cards = page.locator('.observation-list article')
          renderedArticles.push(await cards.count())
          assert.equal(renderedArticles.at(-1), 24)
          const pager = page.getByRole('navigation', { name: 'Observation pages' })
          const previous = pager.getByRole('button', { name: 'Previous', exact: true })
          const next = pager.getByRole('button', { name: 'Next', exact: true })
          await pager.getByText('Showing 1–24 of 1536', { exact: true }).waitFor()
          assert.equal(await previous.isEnabled(), false)
          const firstCard = await cards.first().innerText()
          await next.focus()
          await next.press('Enter')
          await pager.getByText('Showing 25–48 of 1536', { exact: true }).waitFor()
          assert.equal(await cards.count(), 24)
          assert.notEqual(await cards.first().innerText(), firstCard)
          await previous.click()
          assert.equal(await cards.first().innerText(), firstCard)
          await next.click()
          await page.getByLabel('Sort observations').selectOption('oldest')
          await pager.getByText('Showing 1–24 of 1536', { exact: true }).waitFor()
          await page.getByLabel('Sort observations').selectOption('newest')
          await next.click()
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'journal must fit its viewport')
        })
        await timed(label + 'Search', async () => {
          await page.getByRole('searchbox').fill('芦原🦉')
          await journalCount(page, 1)
          await page.getByText('Unique archive anchor 芦原🦉', { exact: true }).waitFor()
          assert.equal(await page.getByRole('navigation', { name: 'Observation pages' }).count(), 0)
          await page.waitForFunction(() => document.querySelector('article img')?.naturalWidth === 192)
          await page.getByRole('searchbox').fill('')
          await journalCount(page, count)
          await page.getByRole('navigation', { name: 'Observation pages' }).getByText('Showing 1–24 of 1536', { exact: true }).waitFor()
        })
        await timed(label + 'Map', async () => {
          await nav(page, 'Map')
          await page.locator('.map-tally').filter({ hasText: /384\s+sightings pinned/ }).waitFor()
          const missing = page.getByText('1152 sightings without coordinates', { exact: true })
          await missing.waitFor()
          const panel = page.getByRole('complementary', { name: 'Map sighting list' })
          const pinned = panel.getByRole('list', { name: 'Pinned sightings', exact: true })
          const pinnedPager = panel.getByRole('group', { name: 'Pinned sightings pages' })
          const pinnedNext = pinnedPager.getByRole('button', { name: 'Next page' })
          assert.equal(await pinned.getByRole('listitem').count(), 12)
          const firstPinned = await pinned.getByRole('listitem').first().innerText()
          await pinnedNext.click()
          await pinnedPager.getByText('Showing 13–24 of 384', { exact: true }).waitFor()
          assert.notEqual(await pinned.getByRole('listitem').first().innerText(), firstPinned)
          await page.getByRole('button', { name: 'Fit all sightings' }).click()
          await pinnedPager.getByText('Showing 1–12 of 384', { exact: true }).waitFor()
          await missing.click()
          const absent = panel.getByRole('list', { name: 'Sightings without coordinates', exact: true })
          const missingPager = panel.getByRole('group', { name: 'Sightings without coordinates pages' })
          await missingPager.getByRole('button', { name: 'Next page' }).click()
          await missingPager.getByText('Showing 13–24 of 1152', { exact: true }).waitFor()
          assert.equal(await absent.getByRole('listitem').count(), 12)
          renderedMapRows.push(await panel.locator('.map-place').count())
          assert.equal(renderedMapRows.at(-1), 24)
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'map must fit its viewport')
        })
        if (label === 'first') {
          await timed('stats', async () => {
            await nav(page, 'Stats')
            const sightings = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Sightings', exact: true }) })
            await sightings.getByText(/^(1,536|1536)$/).waitFor()
            await page.getByLabel('Reporting period').selectOption('2023')
            await sightings.getByText('256', { exact: true }).waitFor()
          })
          await timed('checklists', async () => {
            await nav(page, 'Checklists')
            await page.getByRole('button', { name: /^Active\s*5$/ }).waitFor()
            await page.getByRole('button', { name: /観察リスト Étang 0/ }).click()
            assert.equal(await page.getByRole('checkbox', { name: taxa[0], exact: true }).isChecked(), true)
            await page.getByRole('button', { name: /^Archived\s*3$/ }).click()
            await page.getByRole('button', { name: /観察リスト Étang 6/ }).click()
            const archived = page.getByRole('checkbox', { name: taxa[0], exact: true })
            assert.equal(await archived.isChecked(), true)
            assert.equal(await archived.isDisabled(), true)
          })
        }
        if (mobile) {
          await page.setViewportSize({ width: 320, height: 780 })
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'expanded map must also fit at 320px')
        }
        await nav(page, 'Data')
        input = await timed(label + 'Export', async () => {
          const [download] = await Promise.all([
            page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click(),
          ])
          const chunks = []
          for await (const chunk of await download.createReadStream()) chunks.push(chunk)
          return Buffer.concat(chunks)
        })
        verifyArchive(input, expected)
      } finally { await context.close() }
    }
    const edge = await browser.newPage({ viewport: { width: 320, height: 780 } })
    try {
      edge.on('pageerror', error => errors.push(error.message))
      await edge.goto(origin)
      await edge.getByRole('heading', { name: /Every journal starts/ }).waitFor()
      await nav(edge, 'Data')
      const small = Buffer.from(JSON.stringify({ ...expected, observations: expected.observations.slice(0, 25) }))
      await edge.getByLabel('Open backup').setInputFiles({ name: 'edge.json', mimeType: 'application/json', buffer: small })
      await edge.getByRole('checkbox', { name: /I understand that restore replaces/ }).check()
      await edge.getByRole('button', { name: 'Replace with this backup' }).click()
      await edge.getByText('Restored 25 observations and 8 checklists.', { exact: true }).waitFor()
      await nav(edge, 'Journal')
      const pager = edge.getByRole('navigation', { name: 'Observation pages' })
      await pager.getByRole('button', { name: 'Next', exact: true }).click()
      await pager.getByText('Showing 25–25 of 25', { exact: true }).waitFor()
      const card = edge.locator('.observation-list article')
      assert.equal(await card.count(), 1)
      const edit = card.locator('h3').getByRole('button')
      await edit.click()
      await edge.getByRole('button', { name: 'Close editor' }).click()
      await edge.waitForFunction(() => document.activeElement === document.querySelector('.observation-list .row-title'))
      await edit.click()
      await edge.getByRole('button', { name: 'Delete', exact: true }).click()
      await edge.getByRole('button', { name: 'Delete observation', exact: true }).click()
      await journalCount(edge, 24)
      assert.equal(await pager.count(), 0)
      const add = edge.getByRole('button', { name: 'New observation', exact: true })
      await add.click()
      await edge.getByRole('combobox', { name: 'Species' }).fill('New fixture after page clamp')
      await edge.getByRole('button', { name: 'Save observation' }).click()
      await journalCount(edge, 25)
      await pager.getByText('Showing 1–24 of 25', { exact: true }).waitFor()
      assert.ok(await edge.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'journal pager must fit at 320px')
    } finally { await edge.close() }
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    console.log(JSON.stringify({
      engine: 'chromium', observations: count, years: 6, checklists: 8, photos: photos.length, distinctPhotos: 36,
      photoBytes: photos.reduce((sum, bytes) => sum + bytes.length, 0), backupBytes: original.length,
      viewports: [1440, 390], renderedArticles, renderedMapRows, elapsedMs,
    }, null, 2))
  } finally {
    try { await browser?.close() }
    finally {
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })

