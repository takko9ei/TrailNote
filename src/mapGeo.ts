import type { Observation } from './model'

export type Coordinates = NonNullable<Observation['coordinates']>
export interface MapViewport { width: number; height: number }
export interface MapCamera extends Coordinates { zoom: number }
export interface MapPin { row: Observation; point: Coordinates }
export interface MapCluster { x: number; y: number; pins: MapPin[]; key: string }

export const WORLD_CAMERA: MapCamera = { lat: 0, lng: 0, zoom: 1 }
export const MAX_MAP_ZOOM = 1440
const SINGLE_POINT_ZOOM = 95

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export function wrapLongitude(value: number): number {
  return ((value + 180) % 360 + 360) % 360 - 180
}

export function isMapPoint(point: Coordinates | null | undefined): point is Coordinates {
  return point != null && Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180
}

export function pixelsPerDegree(viewport: MapViewport, camera: MapCamera): number {
  return Math.min(Math.max(1, viewport.width) / 360, Math.max(1, viewport.height) / 180) * camera.zoom
}

export function projectPoint(point: Coordinates, camera: MapCamera, viewport: MapViewport) {
  const scale = pixelsPerDegree(viewport, camera)
  return { x: viewport.width / 2 + wrapLongitude(point.lng - camera.lng) * scale, y: viewport.height / 2 - (point.lat - camera.lat) * scale }
}

export function zoomCamera(camera: MapCamera, multiplier: number): MapCamera {
  return { ...camera, zoom: clamp(camera.zoom * multiplier, 1, MAX_MAP_ZOOM) }
}

export function panCamera(camera: MapCamera, deltaX: number, deltaY: number, viewport: MapViewport): MapCamera {
  const scale = pixelsPerDegree(viewport, camera)
  return { lat: clamp(camera.lat + deltaY / scale, -90, 90), lng: wrapLongitude(camera.lng - deltaX / scale), zoom: camera.zoom }
}

/** Choose the shortest longitudinal arc containing all points, including across the date line. */
export function fitPoints(points: readonly Coordinates[], viewport: MapViewport): MapCamera {
  const places = points.filter(isMapPoint)
  if (!places.length) return WORLD_CAMERA
  const lons = places.map(p => wrapLongitude(p.lng)).sort((a, b) => a - b)
  let gap = -1, start = lons[0]
  for (let i = 0; i < lons.length; i++) {
    const next = i === lons.length - 1 ? lons[0] + 360 : lons[i + 1]
    if (next - lons[i] > gap) { gap = next - lons[i]; start = next }
  }
  const lonSpan = 360 - gap
  let minLat = 90, maxLat = -90
  places.forEach(point => { minLat = Math.min(minLat, point.lat); maxLat = Math.max(maxLat, point.lat) })
  const latSpan = maxLat - minLat
  const baseScale = pixelsPerDegree(viewport, WORLD_CAMERA)
  // Leave ample room for marker controls. Identical coordinates get a useful regional view.
  const innerWidth = Math.max(1, viewport.width - 104)
  const innerHeight = Math.max(1, viewport.height - 104)
  const zoom = lonSpan < 0.00001 && latSpan < 0.00001 ? SINGLE_POINT_ZOOM :
    clamp(0.94 * Math.min(innerWidth / (Math.max(lonSpan, 0.00001) * baseScale), innerHeight / (Math.max(latSpan, 0.00001) * baseScale)), 1, MAX_MAP_ZOOM)
  return { lat: (minLat + maxLat) / 2, lng: wrapLongitude(start + lonSpan / 2), zoom }
}

export function locateRows(rows: readonly Observation[]): MapPin[] {
  return rows.flatMap(row => isMapPoint(row.coordinates) ? [{ row, point: row.coordinates }] : [])
}

/** Clusters are recomputed in screen pixels so zooming can separate nearby records. */
export function groupMapPins(pins: readonly MapPin[], camera: MapCamera, viewport: MapViewport, radius = 31): MapCluster[] {
  const groups: MapCluster[] = []
  for (const pin of pins) {
    const projected = projectPoint(pin.point, camera, viewport)
    const margin = 20
    if (projected.x < -0.01 || projected.y < -0.01 || projected.x > viewport.width + 0.01 || projected.y > viewport.height + 0.01) continue
    const x = clamp(projected.x, margin, Math.max(margin, viewport.width - margin))
    const y = clamp(projected.y, margin, Math.max(margin, viewport.height - margin))
    const near = groups.find(group => (group.x - x) ** 2 + (group.y - y) ** 2 <= radius ** 2)
    if (!near) groups.push({ x, y, pins: [pin], key: pin.row.id })
    else {
      const n = near.pins.length
      near.x = (near.x * n + x) / (n + 1)
      near.y = (near.y * n + y) / (n + 1)
      near.pins.push(pin)
    }
  }
  return groups
}

export function mapCoordinateLabel({ lat, lng }: Coordinates): string {
  const format = (value: number, negative: string, positive: string) => `${Math.abs(value).toFixed(4)}° ${value < 0 ? negative : positive}`
  return `${format(lat, 'S', 'N')}, ${format(lng, 'W', 'E')}`
}
