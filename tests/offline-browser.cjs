/* Run after npm run build. Optional: TRAIL_BROWSER and TRAIL_BROWSER_PATH. */
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { createServer } = require('node:http')
const path = require('node:path')
const { tmpdir } = require('node:os')
const vm = require('node:vm')
const { chromium, firefox, webkit } = require('playwright')
const engines = new Map(Object.entries({ chromium, firefox, webkit }))
const engine = (process.env.TRAIL_BROWSER ?? 'chromium').trim().toLowerCase()
if (!engines.has(engine)) throw new Error(`Unsupported TRAIL_BROWSER "${engine}". Choose chromium, firefox, or webkit.`)
const executablePath = process.env.TRAIL_BROWSER_PATH || (engine === 'chromium' ? process.env.CHROME_PATH : undefined)

const dist = path.resolve(__dirname, '../dist')
const scope = '/trailnote/'
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }
const hash = bytes => createHash('sha256').update(bytes).digest('base64')
const workerContext = { self: {} }
vm.runInNewContext(fs.readFileSync(path.join(dist, 'offline-assets.js'), 'utf8'), workerContext)
const production = workerContext.self.TRAILNOTE_OFFLINE
const index = fs.readFileSync(path.join(dist, 'index.html'))
const cspMeta = 'meta[http-equiv="Content-Security-Policy" i]'
const expectedCsp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
]
const nextIndex = Buffer.from(index.toString().replace('</head>', '<meta name="trailnote-test-build" content="next"></head>'))
const next = { version: production.version + '-next', assets: production.assets.map(([name, digest]) => [name, name === 'index.html' ? hash(nextIndex) : digest]) }
let serveNextBuild = false
let assetFault = ''
const faultedAsset = next.assets.find(([name]) => name.startsWith('assets/MapView-') && name.endsWith('.js'))?.[0]
const observedAssetFaults = []
let authorizedNetworkAvailable = true
const disconnectedNetworkAttempts = []
const prefix = `trailnote-static:${scope}:`
const previous = prefix + production.version
const subsequent = prefix + next.version
const protectedCaches = ['unrelated-test-cache', 'trailnote-static:/another-app/:keep']

assert.ok(production.assets.length > 6)
assert.ok(faultedAsset, 'a lazy JavaScript chunk is needed to simulate a partial release')
assert.ok(production.assets.some(([name]) => name.startsWith('assets/MapView-')))
assert.ok(production.assets.some(([name]) => name.startsWith('assets/DataView-')))
for (const [name, digest] of production.assets) assert.equal(hash(fs.readFileSync(path.join(dist, name))), digest, 'Integrity must match the exact production file: ' + name)

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost')
  if (!authorizedNetworkAvailable) { disconnectedNetworkAttempts.push(url.pathname); response.destroy(); return }
  if (url.pathname === '/other.html') { response.writeHead(200, { 'Content-Type': 'text/html' }); return response.end('<p>Uncontrolled same-origin tab</p>') }
  if (!url.pathname.startsWith(scope)) { response.writeHead(404); return response.end() }
  const name = url.pathname.slice(scope.length) || 'index.html'
  if (name === 'private-http-fixture') { response.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); return response.end('This private test HTTP response must not be cached') }
  const file = path.resolve(dist, name)
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404); return response.end()
  }
  let body = fs.readFileSync(file)
  if (serveNextBuild && name === faultedAsset && assetFault) {
    observedAssetFaults.push(assetFault)
    if (assetFault === 'missing') { response.writeHead(404); return response.end() }
    body = Buffer.concat([body, Buffer.from('\n/* incomplete-release fixture */\n')])
  }
  if (serveNextBuild && name === 'index.html') body = nextIndex
  if (serveNextBuild && name === 'offline-assets.js') body = Buffer.from(`self.TRAILNOTE_OFFLINE = ${JSON.stringify(next)};\n`)
  response.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
  response.end(body)
})

async function ready(page) {
  await page.waitForFunction(() => document.documentElement.dataset.trailnoteOffline === 'ready' && !!navigator.serviceWorker.controller, null, { timeout: 20000 })
}

async function run() {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  let browser, context, profile
  try {
    const origin = `http://127.0.0.1:${server.address().port}`
    if (engine === 'webkit') {
      // Container WebKit's ephemeral stores do not reliably persist IndexedDB Blobs.
      profile = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-offline-webkit-'))
      context = await webkit.launchPersistentContext(profile, { executablePath, serviceWorkers: 'allow' })
    } else {
      browser = await engines.get(engine).launch({
        executablePath,
        ...(engine === 'chromium' ? { args: ['--no-proxy-server'] } : {}),
      })
      context = await browser.newContext({ serviceWorkers: 'allow' })
    }
    const cspViolations = []
    await context.exposeFunction('recordCspViolation', violation => { cspViolations.push(violation) })
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', event => {
        window.recordCspViolation(event.effectiveDirective + ' blocked ' + event.blockedURI)
      })
    })
    const standby = await context.newPage()
    await standby.goto(origin + '/other.html')
    await standby.evaluate(async names => { for (const name of names) await caches.open(name) }, protectedCaches)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.goto(origin + scope + '#journal')
    assert.equal(await page.locator(cspMeta).count(), 1, 'Production HTML must include one CSP meta tag')
    const firstHeadResource = page.locator(`head > :is(${cspMeta}, script, link, style)`).first()
    assert.equal(await firstHeadResource.getAttribute('http-equiv'), 'Content-Security-Policy', 'CSP must precede resource tags')
    const csp = await firstHeadResource.getAttribute('content')
    assert.deepEqual(csp?.split(';').map(directive => directive.trim()), expectedCsp)
    await ready(page)
    assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'), './trailnote.webmanifest')
    const cachedNames = await page.evaluate(async key => (await (await caches.open(key)).keys()).map(request => new URL(request.url).pathname), previous)
    assert.deepEqual(cachedNames.sort(), Array.from(production.assets, ([name]) => scope + name).sort())
    const privateFetched = await page.evaluate(async () => (await (await fetch('./private-http-fixture')).text()).includes('must not be cached'))
    assert.ok(privateFetched)

    await context.setOffline(true)
    authorizedNetworkAvailable = false
    const failedPrivateFetch = await page.evaluate(() => fetch('./private-http-fixture').then(() => false, () => true))
    assert.ok(failedPrivateFetch, 'non-static same-origin HTTP content was not cached or replaced with the app shell')
    await page.reload()
    await page.getByRole('heading', { name: /Every journal starts/ }).waitFor()
    await page.getByRole('button', { name: 'New observation' }).click()
    await page.getByRole('combobox', { name: 'Species' }).fill('Offline test heron')
    await page.getByLabel('Place', { exact: true }).fill('No-network marsh')
    await page.locator('summary').filter({ hasText: 'Coordinates' }).click()
    await page.getByLabel('Latitude').fill('0')
    await page.getByLabel('Longitude').fill('0')
    await page.locator('input[type=file]').setInputFiles({
      name: 'offline.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwzQsFAAHsAQEMctWhAAAAAElFTkSuQmCC', 'base64'),
    })
    await page.getByRole('button', { name: 'Save observation' }).click()
    await page.getByRole('button', { name: 'Offline test heron' }).waitFor()
    await page.getByRole('button', { name: 'Preview photo: offline.png' }).click()
    const photoPreview = page.getByRole('dialog', { name: 'Photo preview' })
    await photoPreview.waitFor()
    await page.waitForFunction(() => document.querySelector('dialog.photo-preview[open] img')?.naturalWidth === 1)
    const [originalPhoto] = await Promise.all([
      page.waitForEvent('download'), photoPreview.getByRole('link', { name: 'Download original' }).click(),
    ])
    assert.equal(originalPhoto.suggestedFilename(), 'offline.png')
    assert.equal(fs.readFileSync(await originalPhoto.path()).toString('base64'), 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwzQsFAAHsAQEMctWhAAAAAElFTkSuQmCC')
    await photoPreview.getByRole('button', { name: 'Close photo preview' }).click()
    await photoPreview.waitFor({ state: 'hidden' })
    const nav = page.getByRole('navigation', { name: 'Workspace' })
    await nav.getByRole('link', { name: 'Map', exact: true }).click()
    await page.getByRole('heading', { name: 'Places you noticed.' }).waitFor()
    await page.getByRole('button', { name: 'Show Offline test heron at No-network marsh' }).waitFor()
    assert.match(await page.evaluate(async () => {
      const result = await fetch('./map-land-50m.svg')
      return result.text()
    }), /Natural Earth/)
    await nav.getByRole('link', { name: 'Checklists', exact: true }).click()
    await page.getByRole('button', { name: 'Create list' }).waitFor()
    await nav.getByRole('link', { name: 'Stats', exact: true }).click()
    await page.getByRole('heading', { name: 'Top species' }).waitFor()
    await nav.getByRole('link', { name: 'Data', exact: true }).click()
    await page.getByRole('heading', { name: 'Data & backups' }).waitFor()
    const downloadEvent = page.waitForEvent('download')
    await page.getByRole('button', { name: /download.*backup/i }).click()
    const download = await downloadEvent
    assert.match(download.suggestedFilename(), /trailnote-backup-.*\.json/)
    const portable = JSON.parse(fs.readFileSync(await download.path(), 'utf8'))
    assert.equal(portable.observations[0].species, 'Offline test heron')
    assert.equal(portable.observations[0].photos.length, 1)
    await page.reload()
    await page.getByRole('heading', { name: 'Data & backups' }).waitFor()
    // A browser may fetch the worker script and its build manifest as an update probe.
    // The server disconnects both probes and the intentionally uncached private fixture;
    // ordinary app assets must still all resolve from the versioned cache.
    const expectedOfflineAttempts = ['offline-worker.js', 'offline-assets.js', 'private-http-fixture'].map(name => scope + name)
    assert.ok(disconnectedNetworkAttempts.every(url => expectedOfflineAttempts.includes(url)), JSON.stringify(disconnectedNetworkAttempts))

    // Reject a missing chunk and then a successful HTTP response with the
    // wrong bytes. A real worker must become redundant, not merely be slow.
    serveNextBuild = true
    authorizedNetworkAvailable = true
    await context.setOffline(false)
    for (const fault of ['missing', 'wrong bytes']) {
      assetFault = fault
      const result = await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration()
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('No terminal state for the attempted update')), 12000)
          registration.addEventListener('updatefound', () => {
            const candidate = registration.installing
            const stateChanged = () => {
              if (!['activated', 'installed', 'redundant'].includes(candidate.state)) return
              clearTimeout(timeout)
              candidate.removeEventListener('statechange', stateChanged)
              resolve(candidate.state)
            }
            candidate.addEventListener('statechange', stateChanged)
            stateChanged()
          }, { once: true })
          registration.update().catch(error => { clearTimeout(timeout); reject(error) })
        })
      })
      assert.equal(result, 'redundant', fault)
      const current = await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration()
        return { keys: await caches.keys(), waiting: !!registration.waiting, active: !!navigator.serviceWorker.controller }
      })
      assert.equal(current.waiting, false, fault)
      assert.equal(current.active, true, fault)
      assert.ok(current.keys.includes(previous), fault)
      assert.ok(!current.keys.includes(subsequent), fault)
    }
    assert.deepEqual(observedAssetFaults, ['missing', 'wrong bytes'])
    assetFault = ''
    authorizedNetworkAvailable = false
    await context.setOffline(true)
    await page.reload()
    await nav.getByRole('link', { name: 'Map', exact: true }).click()
    await page.getByRole('button', { name: 'Show Offline test heron at No-network marsh' }).waitFor()
    assert.equal(await page.locator('meta[name=trailnote-test-build]').count(), 0)

    await nav.getByRole('link', { name: 'Journal', exact: true }).click()
    await page.getByRole('heading', { name: 'Observations', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Offline test heron' }).click()
    const draft = page.getByLabel('Field notes')
    await draft.fill('Unsaved update lifecycle check')
    serveNextBuild = true
    authorizedNetworkAvailable = true
    await context.setOffline(false)
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update())
    await page.waitForFunction(() => document.documentElement.dataset.trailnoteUpdate === 'waiting', null, { timeout: 20000 })
    await page.getByRole('dialog', { name: 'Edit observation' }).waitFor()
    assert.equal(await draft.inputValue(), 'Unsaved update lifecycle check')
    assert.equal(await page.locator('meta[name=trailnote-test-build]').count(), 0)
    const whileWaiting = await page.evaluate(() => caches.keys())
    assert.ok(whileWaiting.includes(previous) && whileWaiting.includes(subsequent), 'active and waiting builds have separate complete caches')
    await page.close()
    await standby.waitForFunction(async ({ previous, subsequent }) => {
      const keys = await caches.keys()
      return !keys.includes(previous) && keys.includes(subsequent)
    }, { previous, subsequent }, { timeout: 20000 })
    for (const protectedName of protectedCaches) assert.ok((await standby.evaluate(() => caches.keys())).includes(protectedName))
    await standby.goto(origin + scope + '#journal')
    await standby.getByRole('button', { name: 'Offline test heron' }).waitFor()
    assert.equal(await standby.locator('meta[name=trailnote-test-build]').getAttribute('content'), 'next')
    await standby.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Data', exact: true }).click()
    const [afterUpdate] = await Promise.all([
      standby.waitForEvent('download'), standby.getByRole('button', { name: /download.*backup/i }).click(),
    ])
    const updated = JSON.parse(fs.readFileSync(await afterUpdate.path(), 'utf8'))
    assert.deepEqual({ ...updated, exportedAt: portable.exportedAt }, portable, 'the repaired update did not alter the journal or original photo')
    assert.deepEqual(cspViolations, [], 'Production workflows must not violate CSP')
    assert.deepEqual(pageErrors, [])
    console.log(`Offline browser passed (${engine}): real network offline reload, journal/photo CRUD, lazy views/map, backup download, bounded cache, rejected incomplete updates, and repaired update waits for unsaved tab closure.`)
  } finally {
    try {
      try { await context?.close() } finally { await browser?.close() }
    } finally {
      try { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2 }) }
      finally {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
      }
    }
  }
}

run().catch(error => { console.error(error); process.exit(1) })
