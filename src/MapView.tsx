/// <reference types="vite/client" />
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowUpRight, Compass, Crosshair, Globe2, LocateFixed, MapPin, Minus, Plus, X } from 'lucide-react'
import { fitPoints, groupMapPins, locateRows, mapCoordinateLabel, MAX_MAP_ZOOM, panCamera, pixelsPerDegree, WORLD_CAMERA, zoomCamera, type MapCamera, type MapCluster, type MapPin as LocatedPin, type MapViewport } from './mapGeo'
import { compareObservationTimes, type Observation } from './model'
import './map.css'

type Props = { rows: readonly Observation[]; onObservation: (row: Observation) => void }
const START: MapViewport = { width: 720, height: 400 }
const ASSET = `${import.meta.env.BASE_URL}map-land-50m.svg`
const LICENSE = `${import.meta.env.BASE_URL}map-license.txt`
const shortDate = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
const PAGE_SIZE = 12

function pageFor(index: number, total: number) {
  const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)
  const page = Math.min(index, last)
  const start = page * PAGE_SIZE
  return { page, last, start, end: Math.min(total, start + PAGE_SIZE) }
}

function MapPages({ label, controls, total, index, onPage }: {
  label: string; controls: string; total: number; index: number; onPage: (page: number) => void
}) {
  const { page, last, start, end } = pageFor(index, total)
  if (!last) return null
  return <div className="map-pages" role="group" aria-label={label + ' pages'}>
    <button type="button" aria-controls={controls} aria-disabled={page === 0}
      onClick={() => { if (page > 0) onPage(page - 1) }}>Previous page</button>
    <p role="status" aria-atomic="true">Showing {start + 1}–{end} of {total}</p>
    <button type="button" aria-controls={controls} aria-disabled={page === last}
      onClick={() => { if (page < last) onPage(page + 1) }}>Next page</button>
  </div>
}

function BaseMap({ camera, viewport }: { camera: MapCamera; viewport: MapViewport }) {
  const scale = pixelsPerDegree(viewport, camera)
  const x = viewport.width / 2 - (180 + camera.lng) * scale
  const y = viewport.height / 2 - (90 - camera.lat) * scale
  const worldWidth = 360 * scale
  const worldHeight = 180 * scale
  const step = camera.zoom > 280 ? .1 : camera.zoom > 75 ? .5 : camera.zoom > 20 ? 2 : camera.zoom > 5 ? 10 : 30
  const grids = (center: number, pixels: number, max?: number) => {
    const half = pixels / scale / 2
    if ((2 * half) / step > 30) return []
    const first = Math.ceil((center - half) / step) * step
    const last = center + half
    const list: number[] = []
    for (let next = first; next <= last + 1e-8; next += step) if (max === undefined || Math.abs(next) <= max + 1e-8) list.push(next)
    return list
  }
  const xGrid = grids(camera.lng, viewport.width)
  const yGrid = grids(camera.lat, viewport.height, 90)
  return <svg className="map-geometry" viewBox={`0 0 ${viewport.width} ${viewport.height}`} aria-hidden="true">
    {[-1, 0, 1].map(offset => <image key={offset} href={ASSET} x={x + offset * worldWidth} y={y} width={worldWidth} height={worldHeight} />)}
    <g className="map-graticule">
      {xGrid.map(lng => <line key={lng} x1={viewport.width / 2 + (lng - camera.lng) * scale} x2={viewport.width / 2 + (lng - camera.lng) * scale} y1={0} y2={viewport.height} />)}
      {yGrid.map(lat => <line key={lat} x1={0} x2={viewport.width} y1={viewport.height / 2 - (lat - camera.lat) * scale} y2={viewport.height / 2 - (lat - camera.lat) * scale} />)}
    </g>
  </svg>
}

function MapPlace({ pin, onOpen }: { pin: LocatedPin; onOpen: () => void }) {
  return <li className="map-place"><button type="button" onClick={onOpen}>
    <MapPin size={16} aria-hidden /><span><strong>{pin.row.species}</strong><small>{pin.row.place || 'Unnamed location'} · {shortDate.format(new Date(pin.row.observedAt))}</small>
      <small className="map-place-coords">{mapCoordinateLabel(pin.point)}</small></span><ArrowUpRight size={15} aria-hidden />
  </button></li>
}

export default function MapView({ rows, onObservation }: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const gesture = useRef<{ pointer: number; x: number; y: number; start: MapCamera } | null>(null)
  const [viewport, setViewport] = useState(START)
  const [manual, setManual] = useState<MapCamera | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [pinnedPage, setPinnedPage] = useState(0)
  const [unplacedPage, setUnplacedPage] = useState(0)
  const [dragging, setDragging] = useState(false)
  const pins = useMemo(() => locateRows(rows).sort((a, b) => compareObservationTimes(b.row.observedAt, a.row.observedAt)), [rows])
  const pinIds = useMemo(() => new Set(pins.map(pin => pin.row.id)), [pins])
  const absent = useMemo(() => rows.filter(row => !pinIds.has(row.id)).sort((a, b) => compareObservationTimes(b.observedAt, a.observedAt)), [rows, pinIds])
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const selectedPins = useMemo(() => pins.filter(pin => selectedIdSet.has(pin.row.id)), [pins, selectedIdSet])
  const visiblePins = selectedPins.length ? selectedPins : pins
  const pinPage = pageFor(pinnedPage, visiblePins.length)
  const missingPage = pageFor(unplacedPage, absent.length)
  if (pinnedPage !== pinPage.page) setPinnedPage(pinPage.page)
  if (unplacedPage !== missingPage.page) setUnplacedPage(missingPage.page)
  const pinLabel = selectedPins.length ? 'Selected sightings' : 'Pinned sightings'
  const autoCamera = useMemo(() => fitPoints(pins.map(pin => pin.point), viewport), [pins, viewport])
  const camera = manual ?? autoCamera
  const groups = useMemo(() => groupMapPins(pins, camera, viewport), [pins, camera, viewport])

  useEffect(() => {
    const node = surface.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setViewport(prior => prior.width === width && prior.height === height ? prior : { width, height })
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch' && !pins.length) return
    if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('button, a')) return
    gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: camera }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current
    if (!start || event.pointerId !== start.pointer) return
    const dx = event.clientX - start.x, dy = event.clientY - start.y
    if (!dragging && Math.hypot(dx, dy) < 4) return
    setDragging(true)
    setManual(panCamera(start.start, dx, dy, viewport))
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.pointer !== event.pointerId) return
    gesture.current = null
    setDragging(false)
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    const delta = ({ ArrowLeft: [48, 0], ArrowRight: [-48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] } as Record<string, number[]>)[event.key]
    if (delta) {
      event.preventDefault()
      setManual(panCamera(camera, delta[0], delta[1], viewport))
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault()
      setManual(zoomCamera(camera, event.key === '-' ? 1 / 1.8 : 1.8))
    }
  }
  function choosePins(ids: string[]) {
    setSelectedIds(ids)
    setPinnedPage(0)
  }
  function selectGroup(group: MapCluster) { choosePins(group.pins.map(pin => pin.row.id)) }
  const viewLabel = camera.zoom < 5 ? 'WORLD VIEW' : camera.zoom < 75 ? 'REGIONAL VIEW' : 'LOCAL VIEW'

  return <section className="map-view" aria-labelledby="map-view-title">
    <header className="map-view-header">
      <div><span className="eyebrow"><Compass size={16} aria-hidden /> FIELD ATLAS</span><h1 id="map-view-title">Places you noticed.</h1><p>Explore your sightings on a private, offline map.</p></div>
      <span className="map-tally"><MapPin size={17} aria-hidden /> <strong>{pins.length}</strong> {pins.length === 1 ? 'sighting pinned' : 'sightings pinned'}</span>
    </header>
    <div className="map-layout">
      <div className="map-panel">
        <div className={`map-surface${pins.length ? '' : ' is-empty'}${dragging ? ' is-dragging' : ''}`} ref={surface}
          role="region" tabIndex={0} aria-label="Interactive observation map" aria-describedby="map-controls-help"
          onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onKeyDown={keys}>
          <BaseMap camera={camera} viewport={viewport} />
          <span className="map-mode"><Compass size={14} aria-hidden /> {viewLabel}</span>
          {groups.map(group => {
            const ids = group.pins.map(pin => pin.row.id)
            const pressed = selectedIds.length === ids.length && ids.every(id => selectedIdSet.has(id))
            const first = group.pins[0].row
            return <button key={group.key} className="map-pin" type="button" aria-pressed={pressed}
              aria-label={ids.length === 1 ? `Show ${first.species}${first.place ? ` at ${first.place}` : ''}` : `Show ${ids.length} nearby sightings`}
              style={{ left: group.x, top: group.y }} onClick={() => selectGroup(group)}>
              {ids.length === 1 ? <MapPin size={19} aria-hidden /> : ids.length}
            </button>
          })}
          <div className="map-zoom" role="group" aria-label="Map controls">
            <button className="map-control" type="button" title="Zoom in" aria-label="Zoom in" disabled={camera.zoom >= MAX_MAP_ZOOM} onClick={() => setManual(zoomCamera(camera, 1.8))}><Plus size={19} aria-hidden /></button>
            <button className="map-control" type="button" title="Zoom out" aria-label="Zoom out" disabled={camera.zoom <= 1} onClick={() => setManual(zoomCamera(camera, 1 / 1.8))}><Minus size={19} aria-hidden /></button>
            <button className="map-control" type="button" title="Fit all sightings" aria-label="Fit all sightings" onClick={() => { setManual(null); choosePins([]) }}><Crosshair size={17} aria-hidden /></button>
            <button className="map-control" type="button" title="World view" aria-label="World view" onClick={() => setManual(WORLD_CAMERA)}><Globe2 size={17} aria-hidden /></button>
          </div>
          {!pins.length && <div className="map-empty"><MapPin size={25} aria-hidden /><strong>No pinned sightings yet</strong><span>Add coordinates to an observation to place it here.</span></div>}
        </div>
        <div className="map-caption">
          <span id="map-controls-help">Drag or use arrow keys to pan. Use +/− to zoom.</span>
          <a href={LICENSE}>Made with Natural Earth</a>
        </div>
      </div>
      <aside className="map-records" aria-label="Map sighting list">
        <div className="map-records-header"><span className="eyebrow">ON THIS MAP</span><h2 ref={listHeading} tabIndex={-1}>{pinLabel}</h2>
          <p aria-live="polite">{visiblePins.length} {visiblePins.length === 1 ? 'record' : 'records'}</p></div>
        {selectedPins.length > 0 && <div className="map-selection">
          <button type="button" className="plain-button" onClick={() => setManual(fitPoints(selectedPins.map(pin => pin.point), viewport))}><LocateFixed size={15} aria-hidden /> Focus selection</button>
          <button type="button" className="plain-button" onClick={() => { listHeading.current?.focus(); choosePins([]) }}><X size={15} aria-hidden /> Show all</button>
        </div>}
        {visiblePins.length ? <>
          <MapPages label={pinLabel} controls="map-pinned-rows" total={visiblePins.length} index={pinnedPage} onPage={setPinnedPage} />
          <ul className="map-place-list" aria-label={pinLabel} id="map-pinned-rows" key={pinLabel + '-' + pinPage.page}>
            {visiblePins.slice(pinPage.start, pinPage.end).map(pin => <MapPlace key={pin.row.id} pin={pin} onOpen={() => onObservation(pin.row)} />)}
          </ul>
        </> :
          <p className="map-list-empty">Your sightings with latitude and longitude will appear in this list.</p>}
        {absent.length > 0 && <details className="map-unplaced">
          <summary>{absent.length} {absent.length === 1 ? 'sighting' : 'sightings'} without coordinates</summary>
          <MapPages label="Sightings without coordinates" controls="map-missing-rows" total={absent.length} index={unplacedPage} onPage={setUnplacedPage} />
          <ul className="map-place-list" aria-label="Sightings without coordinates" id="map-missing-rows" key={missingPage.page}>{absent.slice(missingPage.start, missingPage.end).map(row => <li className="map-place" key={row.id}><button type="button" onClick={() => onObservation(row)}>
            <MapPin size={16} aria-hidden /><span><strong>{row.species}</strong><small>{row.place || 'Unnamed location'}</small></span><ArrowUpRight size={15} aria-hidden />
          </button></li>)}</ul>
        </details>}
      </aside>
    </div>
  </section>
}
