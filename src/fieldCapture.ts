import { compareObservationTimes, normalizeSearch, type Observation } from './model'

export type DevicePosition = NonNullable<Observation['coordinates']>
export type LocationResult = { point: DevicePosition } | { error: 'denied' | 'timeout' | 'unavailable' }
type GeolocationProvider = Pick<Geolocation, 'getCurrentPosition'>
const DEVICE_TIMEOUT = 8000

/** Names only: reusing a label never copies a historical position. */
export function recentPlaceNames(rows: readonly Observation[], limit = 5): string[] {
  if (limit < 1) return []
  const genuine = rows.filter(row => !row.demo && row.place.trim()).sort((a, b) =>
    compareObservationTimes(b.observedAt, a.observedAt) || compareObservationTimes(b.updatedAt, a.updatedAt) || a.id.localeCompare(b.id))
  const keys = new Set<string>()
  const names: string[] = []
  for (const row of genuine) {
    const name = row.place.trim()
    const key = normalizeSearch(name).replace(/\s+/gu, ' ')
    if (!key || keys.has(key)) continue
    keys.add(key)
    names.push(name)
    if (names.length === limit) break
  }
  return names
}

/** One explicit request, never a watch. Cancel suppresses every later browser callback. */
export function captureDevicePosition(provider: GeolocationProvider | undefined, onResult: (result: LocationResult) => void, timeoutMs = DEVICE_TIMEOUT): () => void {
  let active = true
  let watchdog: ReturnType<typeof setTimeout> | undefined
  function cancel() {
    active = false
    if (watchdog !== undefined) clearTimeout(watchdog)
  }
  function finish(result: LocationResult) {
    if (!active) return
    cancel()
    onResult(result)
  }
  if (!provider) {
    finish({ error: 'unavailable' })
    return cancel
  }
  watchdog = setTimeout(() => finish({ error: 'timeout' }), timeoutMs)
  try {
    provider.getCurrentPosition(({ coords }) => {
      const { latitude, longitude } = coords
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        finish({ error: 'unavailable' })
      } else finish({ point: { lat: latitude, lng: longitude } })
    }, error => finish({ error: error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable' }),
    { maximumAge: 0, timeout: timeoutMs, enableHighAccuracy: false })
  } catch {
    finish({ error: 'unavailable' })
  }
  return cancel
}
