/// <reference types="vite/client" />

type OfflineState = 'installing' | 'ready' | 'unavailable'
const UPDATE_INTERVAL_MS = 5 * 60 * 1000

function setOfflineState(state: OfflineState) {
  document.documentElement.dataset.trailnoteOffline = state
  document.dispatchEvent(new Event('trailnote:offline'))
}

function setUpdateWaiting(waiting: boolean) {
  if (waiting) document.documentElement.dataset.trailnoteUpdate = 'waiting'
  else delete document.documentElement.dataset.trailnoteUpdate
  document.dispatchEvent(new Event('trailnote:offline'))
}

/** Development remains uncached. Published app installs update without reloading live tabs. */
export async function registerTrailnoteOffline() {
  if (!import.meta.env.PROD) return
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    setOfflineState('unavailable')
    return
  }
  const worker = new URL(`${import.meta.env.BASE_URL}offline-worker.js`, location.href)
  const expectedScope = new URL('./', worker).href
  const manager = navigator.serviceWorker
  setOfflineState('installing')
  const isControlled = () => manager.controller?.scriptURL === worker.href

  try {
    const existing = await manager.getRegistration(expectedScope)
    const registration = existing?.scope === expectedScope ? existing :
      await manager.register(worker.href, { scope: expectedScope, updateViaCache: 'none' })

    function refreshState() {
      if (isControlled()) setOfflineState('ready')
      setUpdateWaiting(isControlled() && registration.waiting !== null)
    }
    const watched = new WeakSet<ServiceWorker>()
    function watchInstalling() {
      const candidate = registration.installing
      if (!candidate || watched.has(candidate)) return
      watched.add(candidate)
      candidate.addEventListener('statechange', () => {
        if (candidate.state === 'redundant' && !isControlled() && !registration.active) setOfflineState('unavailable')
        refreshState()
      })
    }
    manager.addEventListener('controllerchange', refreshState)
    registration.addEventListener('updatefound', watchInstalling)
    watchInstalling()
    refreshState()

    // Revisit after the app becomes visible, without frequent background polling.
    // The worker is never instructed to take over while this tab is using a prior build.
    let lastCheck = 0
    function checkForUpdate() {
      if (!isControlled() || !navigator.onLine || !registration.active || document.visibilityState === 'hidden') return
      const now = Date.now()
      if (now - lastCheck < UPDATE_INTERVAL_MS) return
      lastCheck = now
      void registration.update().catch(() => { /* The current cached build remains usable. */ })
    }
    if (existing?.scope === expectedScope) checkForUpdate()
    document.addEventListener('visibilitychange', checkForUpdate)
    window.addEventListener('online', checkForUpdate)
  } catch {
    setOfflineState('unavailable')
  }
}
