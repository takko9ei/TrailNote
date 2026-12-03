import { describe, expect, it } from 'vitest'
import { fitPoints, groupMapPins, locateRows, mapCoordinateLabel, panCamera, projectPoint, WORLD_CAMERA, wrapLongitude, zoomCamera } from '../src/mapGeo'
import type { Observation } from '../src/model'

const viewport = { width: 720, height: 400 }
function row(id: string, coordinates?: Observation['coordinates']): Observation {
  const t = '2026-12-03T12:00:00.000Z'
  return { id, species: 'Grey Heron', coordinates, observedAt: t, place: '', count: 1, notes: '', photos: [], updatedAt: t }
}
describe('offline map projection and fitting', () => {
  it('keeps zero and endpoints as valid coordinates; rejects invalid and missing values', () => {
    const rows = [row('prime', {lat: 0, lng: 0}), row('edge', {lat: -90, lng: 180}), row('broken', {lat: NaN, lng: 10}), row('missing'), row('badlong', {lat: 0, lng: 181})]
    expect(locateRows(rows).map(pin => pin.row.id)).toEqual(['prime', 'edge'])
    expect(mapCoordinateLabel({lat: 0, lng: 0})).toBe('0.0000° N, 0.0000° E')
  })
  it('fits sightings across the dateline without treating them as a 358-degree span', () => {
    const points = [{lat: 15, lng: 179}, {lat: 16, lng: -179}]
    const camera = fitPoints(points, viewport)
    expect(camera.lng).toBe(-180)
    expect(camera.zoom).toBeGreaterThan(20)
    for (const point of points) {
      const {x, y} = projectPoint(point, camera, viewport)
      expect(x).toBeGreaterThan(20)
      expect(x).toBeLessThan(viewport.width - 20)
      expect(y).toBeGreaterThan(20)
      expect(y).toBeLessThan(viewport.height - 20)
    }
  })
  it('keeps projected pole points usable inside the viewport', () => {
    const exact = {width: 720, height: 360}
    const pins = locateRows([row('north', {lat: 90, lng: 0}), row('south', {lat: -90, lng: 180})])
    const groups = groupMapPins(pins, WORLD_CAMERA, exact)
    expect(groups).toHaveLength(2)
    for (const group of groups) {
      expect(group.y).toBeGreaterThan(0)
      expect(group.y).toBeLessThan(exact.height)
    }
  })
  it('groups nearby points at world scale but separates them at local scale', () => {
    const pins = locateRows([row('a', {lat: 35.68, lng: 139.68}), row('b', {lat: 35.7, lng: 139.9})])
    const world = groupMapPins(pins, WORLD_CAMERA, viewport)
    expect(world).toHaveLength(1)
    expect(world[0].pins).toHaveLength(2)
    const fit = fitPoints(pins.map(pin => pin.point), viewport)
    expect(groupMapPins(pins, fit, viewport)).toHaveLength(2)
  })
  it('pans and wraps longitude while keeping cameras inside supported ranges', () => {
    expect(fitPoints([], viewport)).toEqual(WORLD_CAMERA)
    expect(wrapLongitude(181)).toBe(-179)
    expect(panCamera({lat: 89, lng: 179, zoom: 1}, -20, 20, viewport)).toMatchObject({lat: 90, lng: -171})
    expect(zoomCamera(WORLD_CAMERA, 0.2).zoom).toBe(1)
    expect(zoomCamera(WORLD_CAMERA, 2000).zoom).toBeLessThan(2000)
  })
})
