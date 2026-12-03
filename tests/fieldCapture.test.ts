import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureDevicePosition, recentPlaceNames } from '../src/fieldCapture'
import type { Observation } from '../src/model'

function syntheticPlace(id: string, place: string, observedAt: string, demo = false): Observation {
  return { id, place, observedAt, demo, species: 'Grey Heron', count: 1, notes: '', coordinates: { lat: 0, lng: 0 }, updatedAt: observedAt, photos: [] }
}

function fakePosition(latitude: number, longitude: number): GeolocationPosition {
  return { coords: { latitude, longitude } } as GeolocationPosition
}

function fakeError(code: number): GeolocationPositionError {
  return { code } as GeolocationPositionError
}

afterEach(() => vi.useRealTimers())

describe('field capture', () => {
  it('returns recent normalized place labels only and excludes samples', () => {
    const places = [
      syntheticPlace('b', '  Willow Reach  ', '2026-03-04T01:00:00Z'),
      syntheticPlace('a', 'Willow  reach', '2026-01-04T01:00:00Z'),
      syntheticPlace('c', 'Fernbank Woods', '2026-01-14T01:00:00Z'),
      syntheticPlace('d', 'Sample Ridge', '2026-07-14T01:00:00Z', true),
      syntheticPlace('e', '', '2026-04-14T01:00:00Z'),
    ]
    expect(recentPlaceNames(places)).toEqual(['Willow Reach', 'Fernbank Woods'])
    expect(recentPlaceNames(places, 1)).toEqual(['Willow Reach'])
    expect(recentPlaceNames(places, 0)).toEqual([])
    expect(places[0].place).toBe('  Willow Reach  ')
  })

  it('makes one non-tracking device request and preserves valid zero coordinates', () => {
    const result = vi.fn()
    const provider = { getCurrentPosition: vi.fn((success: PositionCallback) => success(fakePosition(0, 0))) }
    captureDevicePosition(provider, result)
    expect(provider.getCurrentPosition).toHaveBeenCalledExactlyOnceWith(expect.any(Function), expect.any(Function), { maximumAge: 0, enableHighAccuracy: false, timeout: 8000 })
    expect(result).toHaveBeenCalledExactlyOnceWith({ point: { lat: 0, lng: 0 } })
  })

  it('distinguishes denial, native timeout, unavailable, and invalid coordinates', () => {
    for (const [code, reason] of [[1, 'denied'], [3, 'timeout'], [2, 'unavailable']] as const) {
      const callback = vi.fn()
      const provider = { getCurrentPosition: (_: PositionCallback, failure?: PositionErrorCallback | null) => failure?.(fakeError(code)) }
      captureDevicePosition(provider, callback)
      expect(callback).toHaveBeenCalledExactlyOnceWith({ error: reason })
    }
    const error = vi.fn()
    captureDevicePosition(undefined, error)
    captureDevicePosition({ getCurrentPosition: success => success(fakePosition(91, 10)) }, error)
    expect(error.mock.calls).toEqual([[{ error: 'unavailable' }], [{ error: 'unavailable' }]])
  })

  it('uses a watchdog even if a browser never returns and ignores a late fix', () => {
    vi.useFakeTimers()
    let late: PositionCallback | undefined
    const result = vi.fn()
    captureDevicePosition({ getCurrentPosition: success => { late = success } }, result, 20)
    vi.advanceTimersByTime(21)
    late?.(fakePosition(35, 139))
    expect(result).toHaveBeenCalledExactlyOnceWith({ error: 'timeout' })
  })

  it('suppresses all callbacks and deadline notifications after cancellation', () => {
    vi.useFakeTimers()
    let late: PositionCallback | undefined
    let failure: PositionErrorCallback | null | undefined
    const result = vi.fn()
    const cancel = captureDevicePosition({ getCurrentPosition: (success, reject) => { late = success; failure = reject } }, result)
    cancel()
    late?.(fakePosition(35, 139))
    failure?.(fakeError(1))
    vi.runAllTimers()
    expect(result).not.toHaveBeenCalled()
  })
})
