// Opt-in: one real ~126 MiB portable-archive roundtrip, and one physical over-limit file.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { performance } = require('node:perf_hooks')
const { chromium } = require('playwright')

const MiB = 1024 * 1024
const cap = 128 * MiB
const origin = 'http://localhost:4200'
const dist = path.resolve(__dirname, '../dist')
const date = '2026-01-01T00:00:00.000Z'
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQzosAAAGhAOo2kTzKAAAAAElFTkSuQmCC', 'base64')
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})
const sizeOf = file => fs.statSync(file).size

function paddedPng(size, seed) {
  // A legal private ancillary chunk provides deterministic bytes to exercise
  // real storage/transfer at the limit without manufacturing giant dimensions.
  const out = Buffer.alloc(size, seed)
  const insert = pixel.length - 12
  pixel.copy(out, 0, 0, insert)
  const padding = size - pixel.length - 12
  out.writeUInt32BE(padding, insert)
  out.write('paDd', insert + 4, 'ascii')
  const chunkEnd = insert + 8 + padding
  let crc = 0xffffffff
  for (let i = insert + 4; i < chunkEnd; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ out[i]) & 255]
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunkEnd)
  pixel.copy(out, chunkEnd + 4, insert)
  return out
}

function makeFixture(dir) {
  const backup = path.join(dir, 'near-backup.json')
  const over = path.join(dir, 'over-backup.json')
  const extra = path.join(dir, 'extra-photo.png')
  const digests = new Map()
  const observationNotes = ['Synthetic boundary observation 一', 'Synthetic boundary observation 二']
  const checklists = [{
    id: 'checklist-boundary', name: 'Synthetic checks', archived: false, createdAt: date, updatedAt: date,
    items: [{ id: 'item-boundary', species: 'Grey Heron', completed: true }],
  }]
  const fd = fs.openSync(backup, 'w')
  const write = text => fs.writeFileSync(fd, text)
  try {
    write(JSON.stringify({ format: 'trailnote-backup', version: 1, exportedAt: date }).slice(0, -1) + ',"observations":[')
    for (const [i, note] of observationNotes.entries()) {
      if (i) write(',')
      write(JSON.stringify({
        id: `boundary-${i}`, species: i ? 'Grey Heron' : 'Common Kingfisher', observedAt: date,
        updatedAt: date, count: i + 1, place: 'Fictional marsh', notes: note,
        coordinates: { lat: 12.25 + i, lng: -22.5 },
      }).slice(0, -1) + ',"photos":[')
      for (let j = 0; j < 4; j++) {
        if (j) write(',')
        const id = `photo-${i}-${j}`
        const name = `原本-${i}-${j}.png`
        const base64 = paddedPng(Math.floor(11.8 * MiB) + j, 17 + 4 * i + j).toString('base64')
        const metadata = { id, name, mime: 'image/png' }
        digests.set(id, { metadata, sha256: createHash('sha256').update(base64).digest('hex') })
        write(JSON.stringify(metadata).slice(0, -1) + ',"base64":"')
        write(base64)
        write('"}')
      }
      write(']}')
    }
    write('],"checklists":' + JSON.stringify(checklists) + '}')
  } finally { fs.closeSync(fd) }

  // Valid JSON with permitted trailing whitespace; copy and fill every byte
  // rather than using truncate/sparse storage or Playwright file-size mocks.
  fs.copyFileSync(backup, over)
  const extraSpace = cap + 4096 - sizeOf(backup)
  fs.appendFileSync(over, Buffer.alloc(extraSpace, 0x20))
  fs.writeFileSync(extra, paddedPng(4 * MiB, 77))
  assert.ok(sizeOf(backup) >= cap - 3 * MiB && sizeOf(backup) < cap)
  assert.equal(sizeOf(over), cap + 4096)
  return { backup, over, extra, digests, observationNotes, checklists }
}

// Browser exports compact JSON. Read metadata separately and hash each
// original's complete canonical base64 stream (equivalent to exact bytes)
// without ever materializing the entire JSON or decoded archive in Node.
async function summarize(file) {
  const marker = '"base64":"'
  const digests = []
  let carry = '', summary = '', hash
  for await (const chunk of fs.createReadStream(file, { encoding: 'utf8' })) {
    let text = carry + chunk
    carry = ''
    while (text.length) {
      if (hash) {
        const end = text.indexOf('"')
        if (end === -1) { hash.update(text); break }
        hash.update(text.slice(0, end))
        digests.push(hash.digest('hex'))
        hash = undefined
        text = text.slice(end)
      } else {
        const next = text.indexOf(marker)
        if (next === -1) {
          const safe = Math.max(text.length - marker.length + 1, 0)
          summary += text.slice(0, safe)
          carry = text.slice(safe)
          break
        }
        summary += text.slice(0, next + marker.length)
        hash = createHash('sha256')
        text = text.slice(next + marker.length)
      }
    }
  }
  assert.equal(hash, undefined, 'each photo has closing JSON delimiter')
  const metadata = JSON.parse(summary + carry)
  const photos = metadata.observations.flatMap(row => row.photos)
  assert.equal(digests.length, photos.length)
  return {
    metadata,
    digests: new Map(photos.map(({ base64, ...metadata }, i) => [metadata.id, { metadata, sha256: digests[i] }])),
  }
}

const timings = {}
async function timed(name, action) {
  const start = performance.now()
  const result = await action()
  timings[name] = Math.round(performance.now() - start)
  return result
}
async function run() {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-backup-boundary-'))
  let browser, context
  try {
    const fixture = await timed('generate', () => makeFixture(dir))
    browser = await chromium.launch({
      executablePath: process.env.TRAIL_BROWSER_PATH || process.env.CHROME_PATH,
      args: ['--disable-background-networking'],
    })
    context = await browser.newContext({
      viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true,
    })
    const errors = [], outside = []
    await context.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { outside.push(url.href); return route.abort() }
      const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(120_000)
    page.on('pageerror', error => errors.push(error.message))
    let downloads = 0
    page.on('download', () => { downloads++ })
    const button = name => page.getByRole('button', { name, exact: true })
    const heading = name => page.getByRole('heading', { name, exact: true })
    const nav = name => page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true }).click()
    const open = page.getByLabel('Open backup')
    const allow = page.getByRole('checkbox', { name: /I understand that restore replaces/ })
    await page.goto(origin + '/#data')
    await heading('Data & backups').waitFor()
    await timed('preview', async () => {
      await open.setInputFiles(fixture.backup)
      await heading('Review backup restore').waitFor()
    })
    assert.match(await page.locator('.tn-data-preview-stats').innerText(), /2 observations\s+8 original photos\s+1 checklist/)
    await allow.check()
    await timed('restore', async () => {
      await button('Replace with this backup').click()
      await page.getByText('Restored 2 observations and 1 checklist.', { exact: true }).waitFor()
    })
    await button('Check backup size').click()
    const budget = page.getByRole('status').filter({ hasText: 'Full backup size:' })
    await budget.waitFor()
    const archiveSize = sizeOf(fixture.backup)
    const humanBytes = await page.evaluate(value => value.toLocaleString(), archiveSize)
    assert.ok((await budget.innerText()).includes(`(${humanBytes} bytes)`), 'preflight reports exact serialized size')
    assert.equal(downloads, 0)
    const exported = await timed('export', async () => {
      const [download] = await Promise.all([page.waitForEvent('download'), button('Download backup').click()])
      return download.path()
    })
    const verified = await timed('verify', () => summarize(exported))
    const expected = await summarize(fixture.backup)
    assert.deepEqual(verified.digests, fixture.digests)
    assert.deepEqual({ ...verified.metadata, exportedAt: date }, expected.metadata)
    assert.equal(sizeOf(exported), sizeOf(fixture.backup))
    fs.unlinkSync(exported)

    await open.setInputFiles(fixture.over)
    await page.getByRole('alert').filter({ hasText: /128 MiB/ }).waitFor()
    assert.equal(await heading('Review backup restore').count(), 0)
    await nav('Journal')
    for (const note of fixture.observationNotes) await page.getByText(note, { exact: true }).waitFor()

    // The padded image is a real, decodable original, not a size-only dummy.
    await button('Preview photo: 原本-0-0.png').click()
    const imageDialog = page.getByRole('dialog', { name: 'Photo preview', exact: true })
    await imageDialog.waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] img')].some(img => img.naturalWidth === 1))
    await page.keyboard.press('Escape')
    await imageDialog.waitFor({ state: 'hidden' })

    // A new original makes a previously valid backup too large; both the
    // budget check and download attempt must retain data and report the limit.
    await button('New observation').click()
    const editor = page.getByRole('dialog', { name: 'New observation', exact: true })
    await editor.getByRole('combobox', { name: 'Species' }).fill('Japanese Tit')
    await editor.getByLabel('Field notes').fill('Extra photo remains saved')
    await editor.locator('input[type=file]').setInputFiles(fixture.extra)
    await editor.getByRole('button', { name: 'Save observation', exact: true }).click()
    await page.getByText('Extra photo remains saved', { exact: true }).waitFor()
    await nav('Data')
    await button('Check backup size').click()
    const overflow = page.getByRole('alert').filter({ hasText: /This full backup exceeds TrailNote/ })
    await overflow.waitFor()
    await button('Download backup').click()
    await overflow.waitFor()
    assert.match(await overflow.innerText(), /CSV of the observations, but it does not include original photos or checklists/)
    assert.equal(downloads, 1, 'overflow produces no full backup download')
    await nav('Journal')
    await page.reload()
    for (const note of [...fixture.observationNotes, 'Extra photo remains saved']) await page.getByText(note, { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(outside, [])
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ engine: 'chromium', originals: 8, archiveBytes: sizeOf(fixture.backup),
      overLimitBytes: sizeOf(fixture.over), exportPreflight: 'rejected after 4 MiB addition', timingsMs: timings }, null, 2))
  } finally {
    try { await context?.close() }
    finally {
      try { await browser?.close() }
      finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 }) }
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
