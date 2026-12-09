import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { liveQuery } from 'dexie'
import { Archive, ArrowDownWideNarrow, Binoculars, Bird, BookOpen, Camera, ChartNoAxesColumnIncreasing, ChevronDown, ChevronLeft, ChevronRight, Compass, Crosshair, Feather, Footprints, Leaf, ListChecks, Map as MapIcon, MapPin, Plus, Search, ShieldCheck, Sprout, X } from 'lucide-react'
import { db, deleteObservation, loadJournal, ObservationConflict, removeExamples, saveObservation, seedExamples } from './db'
import { buildObservation, createObservationSelector, localDateTimeValue, MAX_PHOTOS, preparePhotos, totals, type Observation, type Photo, type SortOrder } from './model'
import { findTaxa, journalSpeciesSearchText } from './species'
import { canonicalStatsSpecies } from './stats'
import { captureDevicePosition, recentPlaceNames } from './fieldCapture'
import PhotoPreview from './PhotoPreview'

const MapView = lazy(() => import('./MapView'))
const ChecklistView = lazy(() => import('./ChecklistView'))
const StatsView = lazy(() => import('./StatsView'))
const DataView = lazy(() => import('./DataView'))
const views = [
  { id: 'journal', title: 'Journal', icon: BookOpen },
  { id: 'map', title: 'Map', icon: MapIcon },
  { id: 'lists', title: 'Checklists', icon: ListChecks },
  { id: 'stats', title: 'Stats', icon: ChartNoAxesColumnIncreasing },
  { id: 'data', title: 'Data', icon: Archive },
] as const
type View = (typeof views)[number]['id']

function readView(): View | undefined {
  return views.find(item => `#${item.id}` === window.location.hash)?.id
}

function WorkspaceNav({ view, className }: { view: View; className: string }) {
  return <nav className={className} aria-label="Workspace">
    {views.map(({ id, title, icon: Icon }) => <a key={id} href={`#${id}`} aria-current={id === view ? 'page' : undefined}><Icon size={18} aria-hidden />{id === 'lists' ? <><span className="workspace-label">Checklists</span><span className="workspace-label-short" aria-hidden="true">Lists</span></> : <span>{title}</span>}</a>)}
  </nav>
}

function OfflineStatus() {
  const read = () => ({
    state: document.documentElement.dataset.trailnoteOffline,
    waiting: document.documentElement.dataset.trailnoteUpdate === 'waiting',
  })
  const [offline, setOffline] = useState(read)
  useEffect(() => {
    const refresh = () => setOffline(read())
    document.addEventListener('trailnote:offline', refresh)
    refresh()
    return () => document.removeEventListener('trailnote:offline', refresh)
  }, [])
  if (!offline.state) return null
  return <span>{offline.waiting ? 'Update ready. Save your work, then close all TrailNote tabs.' :
    offline.state === 'ready' ? 'Ready to use offline' : offline.state === 'installing' ? 'Preparing offline access…' : 'Offline access unavailable'}</span>
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function Brand() {
  return <div className="brand"><span className="brand-mark"><Bird size={23} aria-hidden /></span><span>TrailNote<small>FIELD JOURNAL</small></span></div>
}

function FieldIllustration() {
  return <svg className="field-art" viewBox="0 0 400 230" aria-hidden="true">
    <defs>
      <pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="1" cy="2" r="0.9" fill="#547158" opacity=".5" /></pattern>
      <linearGradient id="field-color"><stop stopColor="#cad5ad" stopOpacity="0"/><stop offset="1" stopColor="#cad5ad" stopOpacity=".9"/></linearGradient>
    </defs>
    <path d="M38 157C137 120 154 30 250 28c61-2 73 69 131 68v134H43Z" fill="url(#field-color)"/>
    <path d="M219 225c15-55 41-93 105-126 23-12 48-26 70-48v179H218Z" fill="url(#dots)"/>
    <g fill="none" stroke="#65805c" strokeWidth="1" opacity=".65">
      <path d="M68 187c81-24 140-22 195-67 49-40 44-78 117-99"/>
      <path d="M81 197c96-31 157-17 210-70 58-58 35-68 99-94"/>
      <path d="M119 209c75-20 153-24 209-77 40-39 35-65 69-77"/>
      <path d="M150 222c112-14 155-49 197-86 18-16 36-52 53-57"/>
      <path d="M47 176c92-22 168-29 214-82 20-23 22-68 88-87"/>
      <path d="M105 143c38-10 100-31 118-69 14-29 25-52 59-64"/>
    </g>
    <circle cx="285" cy="57" r="25" fill="#e2b76f" opacity=".8" />
    <g fill="#29483d">
      <path d="M199 101c31-16 45-13 62-3 20-9 44-8 81 11-22-4-48-5-73 5-6 3-9 6-14 6-11-15-34-18-56-19Z"/>
      <path d="M272 140c16-9 29-9 43 0 12-5 24-6 41 1-17 0-25 3-34 7-4 3-7 5-10 5-11-10-26-12-40-13Z" opacity=".82"/>
    </g>
    <path d="M125 204c43-32 102-29 123-24" stroke="#547158" strokeDasharray="4 5" fill="none"/>
    <circle cx="241" cy="180" r="4" fill="#38644f"/>
  </svg>
}

const JOURNAL_PAGE_SIZE = 24

function ObservationCard({ row, onEdit }: { row: Observation; onEdit: (trigger: HTMLButtonElement) => void }) {
  const date = new Date(row.observedAt)
  return <article className="observation-card">
    <div className="observation-avatar">{row.photos[0] ? <PhotoPreview key={row.photos[0].id} photo={row.photos[0]} /> : <Bird aria-hidden size={24} />}</div>
    <div className="observation-desc">
      <div className="observation-title"><h3><button type="button" className="row-title" onClick={event => onEdit(event.currentTarget)}>{row.species}</button></h3>{row.demo && <span className="sample-chip">Sample</span>}</div>
      <div className="observation-meta">
        <span>{shortDate.format(date)} <span className="meta-dot">·</span> {timeFormat.format(date)}</span>
        {row.place && <span><MapPin size={14} aria-hidden />{row.place}</span>}
      </div>
      {row.notes && <p>{row.notes}</p>}
    </div>
    <div className="row-detail" aria-label={`${row.count} observed`}>{row.count}<small>seen</small></div>
  </article>
}

type JournalChange = 'saved' | 'deleted'

function storageProblem(cause: unknown, action: 'save' | 'delete') {
  const name = cause && typeof cause === 'object' && 'name' in cause ? cause.name : undefined
  const lead = action === 'save' ? 'Observation not saved. Your draft is still open.' : 'Observation not deleted.'
  // Dexie can wrap a native commit-time quota failure in an AbortError.
  // An ordinary abort on its own is not proof of storage pressure.
  const inner = name === 'AbortError' && cause && typeof cause === 'object' && 'inner' in cause ? cause.inner : undefined
  const quota = name === 'QuotaExceededError' ||
    (inner && typeof inner === 'object' && 'name' in inner && inner.name === 'QuotaExceededError')
  if (quota) return lead + (action === 'save'
    ? ' Browser storage is full. Free up device space or remove an attachment from this draft, then try again.'
    : ' Browser storage is full. Free up device space, then try again.')
  if (name === 'SecurityError' || name === 'InvalidStateError') return lead + ' Allow this site to store data, then try again.'
  return lead + ' The browser could not finish the storage operation. Try again.'
}

function ObservationEditor({ row, recentPlaces, onClose, onChanged, onConflict }: { row?: Observation; recentPlaces: readonly string[]; onClose: (reason?: JournalChange) => void; onChanged: (change: JournalChange) => void; onConflict: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const confirmationDialog = useRef<HTMLDialogElement>(null)
  const speciesInput = useRef<HTMLInputElement>(null)
  const speciesOptions = useRef<HTMLUListElement>(null)
  const coordinatesPanel = useRef<HTMLDetailsElement>(null)
  const errorText = useRef<HTMLParagraphElement>(null)
  const writing = useRef(false)
  const cancelDeviceRequest = useRef<(() => void) | undefined>(undefined)
  const [place, setPlace] = useState(row?.place ?? '')
  const [latitude, setLatitude] = useState(row?.coordinates?.lat.toString() ?? '')
  const [longitude, setLongitude] = useState(row?.coordinates?.lng.toString() ?? '')
  const [locating, setLocating] = useState(false)
  const [locationNote, setLocationNote] = useState('')
  const [species, setSpecies] = useState(row?.species ?? '')
  const [initialDate] = useState(() => {
    const date = row ? new Date(row.observedAt) : new Date()
    const year = date.getFullYear()
    return year >= 1 && year <= 9999 ? localDateTimeValue(date) : ''
  })
  const retainOriginalDate = !!row && initialDate === ''
  const [photos, setPhotos] = useState<Photo[]>(row?.photos ?? [])
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [confirmation, setConfirmation] = useState<'discard' | 'delete'>()
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const suggestions = useMemo(() => findTaxa(species), [species])
  const showSuggestions = suggestionsOpen && suggestions.length > 0
  useLayoutEffect(() => {
    const list = speciesOptions.current
    if (!showSuggestions || !list) return
    if (activeSuggestion < 0) { list.scrollTop = 0; return }
    const option = list.children.item(activeSuggestion)
    if (!option) return
    const top = list.getBoundingClientRect().top + list.clientTop
    const bottom = top + list.clientHeight
    const bounds = option.getBoundingClientRect()
    // Scroll only this popup, not the editor or page; focus stays on the combobox.
    if (bounds.top < top) list.scrollTop -= Math.ceil(top - bounds.top)
    else if (bounds.bottom > bottom) list.scrollTop += Math.ceil(bounds.bottom - bottom)
  }, [activeSuggestion, showSuggestions, suggestions])
  useEffect(() => {
    if (!dirty) return
    const warnAboutDraft = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    // Keep the warning through failed or still-pending writes. A committed save,
    // confirmed discard, or successful deletion unmounts the editor and removes it.
    window.addEventListener('beforeunload', warnAboutDraft)
    return () => window.removeEventListener('beforeunload', warnAboutDraft)
  }, [dirty])
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    speciesInput.current?.focus({ preventScroll: true })
    return () => { cancelDeviceRequest.current?.(); element?.close() }
  }, [])
  useEffect(() => {
    const element = confirmationDialog.current
    if (confirmation && !element?.open) element?.showModal()
    if (!confirmation && element?.open) element.close()
    return () => { if (element?.open) element.close() }
  }, [confirmation])
  useEffect(() => { if (error || conflict) errorText.current?.focus() }, [error, conflict])
  function mutationFailed(cause: unknown, action: 'save' | 'delete') {
    if (!(cause instanceof ObservationConflict)) { setError(storageProblem(cause, action)); return }
    setConfirmation(undefined)
    setConflict(true)
    onConflict()
  }
  function closeConfirmation() { if (!writing.current) { setConfirmation(undefined); setError('') } }
  function requestClose() {
    if (writing.current) return
    stopLocation()
    if (dirty) { setError(''); setConfirmation('discard') }
    else onClose()
  }
  function stopLocation(note = '') {
    cancelDeviceRequest.current?.()
    cancelDeviceRequest.current = undefined
    setLocating(false)
    setLocationNote(note)
  }
  function useDeviceLocation() {
    if (locating || writing.current || confirmation) return
    setLocating(true)
    setLocationNote('Requesting location from this browser…')
    let provider: Geolocation | undefined
    try { provider = window.isSecureContext ? navigator.geolocation : undefined } catch { /* Manual entry remains available. */ }
    cancelDeviceRequest.current = captureDevicePosition(provider, result => {
      setLocating(false)
      if ('point' in result) {
        setLatitude(result.point.lat.toString())
        setLongitude(result.point.lng.toString())
        setDirty(true)
        setLocationNote('Coordinates filled. Review them before saving.')
      } else {
        const explanation = result.error === 'denied' ? 'Location access was denied.' :
          result.error === 'timeout' ? 'Location request timed out.' : 'Device location is unavailable in this browser.'
        setLocationNote(explanation + ' Enter coordinates manually, or leave them blank.')
      }
    })
  }
  function enterCoordinate(setValue: (value: string) => void, value: string) {
    stopLocation(locating ? 'Using your manually entered coordinates.' : '')
    setValue(value)
    setDirty(true)
  }
  function chooseTaxon(name: string) {
    setSpecies(name); setDirty(true); setSuggestionsOpen(false); setActiveSuggestion(-1)
  }
  function revealInvalidCoordinates() {
    const panel = coordinatesPanel.current
    // WebKit may already have marked hidden controls as unfocusable when the invalid event fires.
    // The submit button's activation (including implicit Enter) runs earlier.
    if (panel && !panel.open && panel.querySelector('input:invalid')) panel.open = true
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writing.current || confirmation || conflict) return
    stopLocation()
    writing.current = true; setError(''); setBusy(true)
    const data = new FormData(event.currentTarget)
    const get = (key: string) => String(data.get(key) ?? '')
    try {
      const lat = get('latitude').trim(), lng = get('longitude').trim()
      if ((!lat && lng) || (lat && !lng)) throw new Error('Enter both latitude and longitude, or leave both blank.')
      const item = buildObservation({
        species, observedAt: row && get('date') === initialDate ? row.observedAt : get('date'), place: get('place'), count: Number(get('count')),
        notes: get('notes'), photos, coordinates: lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined,
      }, row)
      try { await saveObservation(item, row) }
      catch (cause) { mutationFailed(cause, 'save'); return }
      onChanged('saved')
      onClose('saved')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this observation.')
    } finally { writing.current = false; setBusy(false) }
  }
  async function remove() {
    if (!row || writing.current || conflict) return
    writing.current = true; setError(''); setBusy(true)
    try {
      await deleteObservation(row)
      onChanged('deleted')
      onClose('deleted')
    } catch (cause) {
      mutationFailed(cause, 'delete')
    } finally { writing.current = false; setBusy(false) }
  }
  return <dialog ref={dialog} className="editor" aria-labelledby="editor-title" onCancel={event => { event.preventDefault(); requestClose() }}>
    <div className="editor-heading"><div><span className="eyebrow"><Feather aria-hidden size={14} /> IN THE FIELD</span><h2 id="editor-title">{row ? 'Edit observation' : 'New observation'}</h2></div>
    <button className="icon-button" type="button" aria-label="Close editor" onClick={requestClose}><X size={21} aria-hidden /></button></div>
    <form onSubmit={save} onChange={() => setDirty(true)}>
      <fieldset disabled={busy} className="editor-fields">
        <div className="species-field">
          <label htmlFor="species">Species <span aria-hidden>*</span></label>
          <input ref={speciesInput} id="species" name="species" role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions} aria-controls="species-options"
            aria-activedescendant={showSuggestions && activeSuggestion >= 0 ? `taxon-${activeSuggestion}` : undefined}
            required maxLength={160} autoComplete="off" placeholder="e.g. Kingfisher, カワセミ, or an unknown bird"
            value={species} onBlur={() => setSuggestionsOpen(false)}
            onChange={event => { setSpecies(event.target.value); setSuggestionsOpen(true); setActiveSuggestion(-1) }}
            onKeyDown={event => {
              if (!showSuggestions) {
                if (suggestions.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault(); setSuggestionsOpen(true)
                  setActiveSuggestion(event.key === 'ArrowDown' ? 0 : suggestions.length - 1)
                }
                return
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const direction = event.key === 'ArrowDown' ? 1 : -1; setActiveSuggestion(index => index < 0 ? (direction > 0 ? 0 : suggestions.length - 1) : (index + direction + suggestions.length) % suggestions.length) }
              if (event.key === 'Enter' && activeSuggestion >= 0) { event.preventDefault(); chooseTaxon(suggestions[activeSuggestion].common) }
              if (event.key === 'Escape') { event.preventDefault(); setSuggestionsOpen(false); setActiveSuggestion(-1) }
            }} />
          <ul ref={speciesOptions} id="species-options" role="listbox" aria-label="Species suggestions" className="suggestions" hidden={!showSuggestions}>
            {showSuggestions && suggestions.map((item, i) => <li id={`taxon-${i}`} key={item.scientific} role="option" aria-selected={i === activeSuggestion}
              onMouseDown={event => event.preventDefault()} onClick={() => chooseTaxon(item.common)}>
              <strong>{item.common}</strong><small>{item.scientific} · {item.japanese} · {item.chinese}</small>
            </li>)}
          </ul>
        </div>
        <div className="field-grid">
          <label>Date and time {!retainOriginalDate && <span aria-hidden>*</span>}<input name="date" type="datetime-local" required={!retainOriginalDate} defaultValue={initialDate}
            aria-describedby={retainOriginalDate ? 'editor-date-original editor-date-zone' : 'editor-date-zone'} /></label>
          <label>Count <span aria-hidden>*</span><input name="count" type="number" min={1} max={999999} step={1} required defaultValue={row?.count ?? 1} /></label>
        </div>
        {retainOriginalDate && <small id="editor-date-original" style={{ color: 'var(--muted)' }}>Original date and time (UTC): <strong>{row.observedAt}</strong>. Leave the date and time blank to keep this exact timestamp, or enter a replacement in years 1–9999.</small>}
        <small id="editor-date-zone" style={{ color: 'var(--muted)' }}>Times use this device’s time zone. If a new time occurs twice when clocks turn back, TrailNote uses the earlier occurrence.</small>
        <div className="field-place">
          <label>Place<input name="place" maxLength={180} placeholder="Park, trail, or your own place name" value={place} onChange={event => setPlace(event.target.value)} /></label>
          {!!recentPlaces.length && <div className="recent-places" role="group" aria-label="Recent places"><span>Recent places <small>Names only</small></span>
            <div className="recent-place-buttons">{recentPlaces.map(name => <button key={name} type="button" onClick={() => { setPlace(name); setDirty(true) }}>{name}</button>)}</div></div>}
        </div>
        <details ref={coordinatesPanel} className="coordinates" open={row?.coordinates ? true : undefined}>
          <summary><MapPin size={16} aria-hidden /> Coordinates <small>Optional</small><ChevronDown size={16} aria-hidden /></summary>
          <div className="device-location">
            <div className="device-location-actions"><button className="secondary" type="button" onClick={useDeviceLocation} disabled={locating} aria-describedby="device-location-help"><Crosshair size={16} aria-hidden /> Use device location</button>
              {locating && <button className="plain-button" type="button" onClick={() => stopLocation('Stopped waiting. You can enter coordinates manually.')}>Cancel location request</button>}</div>
            <p id="device-location-help">Only on request. TrailNote fills the coordinate fields and does not send them anywhere. The place name is not changed.</p>
            <p className="device-location-status" role="status">{locationNote}</p>
          </div>
          <div className="field-grid"><label>Latitude<input name="latitude" type="number" min={-90} max={90} step="any" placeholder="35.6895" value={latitude} onChange={event => enterCoordinate(setLatitude, event.target.value)} /></label>
          <label>Longitude<input name="longitude" type="number" min={-180} max={180} step="any" placeholder="139.6917" value={longitude} onChange={event => enterCoordinate(setLongitude, event.target.value)} /></label></div>
        </details>
        <label>Field notes<textarea name="notes" rows={3} maxLength={7000} placeholder="Behavior, weather, a song you heard…" defaultValue={row?.notes ?? ''} /></label>
        <div className="photos"><div className="photo-heading"><strong>Photos</strong><small>{photos.length}/{MAX_PHOTOS} · up to 12 MB each</small></div>
          <label className="upload-button"><Camera size={17} aria-hidden /> Add photos<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif" multiple disabled={photos.length >= MAX_PHOTOS}
            onChange={event => {
              try { const added = preparePhotos(Array.from(event.target.files ?? []), photos.length); setPhotos(previous => [...previous, ...added]); setDirty(true); setError('') }
              catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add photos.') }
              event.target.value = ''
            }} /></label>
          {photos.length > 0 && <div className="photo-tray">{photos.map(photo => <div className="photo-tile" key={photo.id}><PhotoPreview photo={photo} /><button type="button" className="icon-button" aria-label={`Remove ${photo.name}`} onClick={() => { setPhotos(existing => existing.filter(item => item.id !== photo.id)); setDirty(true) }}><X size={13} aria-hidden /></button></div>)}</div>}
        </div>
      </fieldset>
      {(error || conflict) && !confirmation && <p role="alert" tabIndex={-1} ref={errorText} className="notice error">{conflict ? 'This observation changed or was removed in another tab or by a restore. Your draft is still open. Copy any changes you want to keep, then close the editor and reopen the latest observation if it still exists.' : error}</p>}
      <div className="editor-footer">{row && <button type="button" className="text-danger" disabled={busy || conflict} onClick={() => { stopLocation(); setError(''); setConfirmation('delete') }}>Delete</button>}<div className="inline-actions"><button type="button" className="secondary" onClick={requestClose}>Cancel</button><button type="submit" className="primary" disabled={busy || conflict} onClick={revealInvalidCoordinates}>{busy ? 'Working…' : 'Save observation'}</button></div></div>
      <dialog ref={confirmationDialog} role="alertdialog" aria-labelledby="editor-confirm-title" aria-describedby="editor-confirm-description" className="editor-confirm"
        onCancel={event => { event.preventDefault(); event.stopPropagation(); closeConfirmation() }}>
        {confirmation && <>
          <h3 id="editor-confirm-title">{confirmation === 'discard' ? 'Discard unsaved changes?' : 'Permanently delete this observation and its photos?'}</h3>
          <p id="editor-confirm-description">{confirmation === 'discard' ? 'Any edits since the last save will be lost.' : 'Deleting this observation cannot be undone here.'}</p>
          {error && <p role="alert" tabIndex={-1} ref={errorText} className="notice error">{error}</p>}
          <div className="inline-actions">
            <button type="button" className="secondary" autoFocus disabled={busy} onClick={closeConfirmation}>{confirmation === 'discard' ? 'Keep editing' : 'Keep observation'}</button>
            <button type="button" className="danger" disabled={busy} onClick={() => { if (confirmation === 'discard') onClose(); else void remove() }}>{confirmation === 'discard' ? 'Discard' : 'Delete observation'}</button>
          </div>
        </>}
      </dialog>
    </form>
  </dialog>
}

export default function App() {
  const [view, setView] = useState<View>(() => readView() ?? 'journal')
  const [rows, setRows] = useState<Observation[]>([])
  const [loading, setLoading] = useState(true)
  const [storageError, setStorageError] = useState('')
  const [liveError, setLiveError] = useState(false)
  const [journalError, setJournalError] = useState('')
  const [storageRetry, setStorageRetry] = useState(0)
  const [editor, setEditor] = useState<{ row?: Observation } | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortOrder>('newest')
  const [journalPage, setJournalPage] = useState(0)
  const [showSamples, setShowSamples] = useState(true)
  const [sampleBusy, setSampleBusy] = useState(false)
  const [announce, setAnnounce] = useState('')
  const [loadedDemo, setLoadedDemo] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const topAddRef = useRef<HTMLButtonElement>(null)
  const hasSnapshot = useRef(false)
  const editorTrigger = useRef<HTMLElement | null>(null)
  function openEditor(row?: Observation, trigger?: HTMLElement) {
    editorTrigger.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setEditor({ row })
  }
  function closeEditor(reason?: JournalChange) {
    setEditor(null)
    window.requestAnimationFrame(() => {
      const trigger = editorTrigger.current
      const fallback = topAddRef.current
      if (reason !== 'deleted' && trigger?.isConnected && trigger !== document.body && !trigger.matches(':disabled')) trigger.focus({ preventScroll: true })
      else fallback?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    const navigate = () => {
      const next = readView()
      if (next) setView(next)
      else if (!window.location.hash) setView('journal')
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    let active = true
    let subscription: { unsubscribe: () => void } | undefined
    const fail = () => {
      if (!active) return
      if (hasSnapshot.current) setLiveError(true)
      else setStorageError('Your browser could not open local storage. Check that this site can store data, then retry.')
      setLoading(false)
    }
    // Open outside liveQuery: it intentionally suppresses DatabaseClosedError,
    // which otherwise leaves a denied first open stuck in the loading state.
    const opening = db.isOpen() ? Promise.resolve() : db.open()
    void opening.then(() => {
      if (!active) return
      // A single committed-snapshot stream owns rows. Never merge a local write over
      // a newer snapshot, and never reinitialize an already open editor from the stream.
      subscription = liveQuery(() => loadJournal()).subscribe({
        next: result => {
          if (!active) return
          const first = !hasSnapshot.current
          hasSnapshot.current = true
          setRows(result)
          setStorageError('')
          setLiveError(false)
          setLoading(false)
          if (first && storageRetry) window.requestAnimationFrame(() => {
            if (active) topAddRef.current?.focus({ preventScroll: true })
          })
        },
        error: fail,
      })
    }).catch(fail)
    return () => { active = false; subscription?.unsubscribe() }
  }, [storageRetry])
  async function samples(remove = false) {
    setSampleBusy(true); setAnnounce(''); setJournalError('')
    try {
      if (remove) await removeExamples()
      else { await seedExamples(); setShowSamples(true); setLoadedDemo(true) }
      setAnnounce(remove ? 'Sample observations removed.' : 'Three sample observations added.')
    } catch {
      setJournalError('TrailNote could not change sample records. Try again; your personal entries are unaffected.')
    } finally { setSampleBusy(false) }
  }

  const personal = useMemo(() => rows.filter(row => !row.demo), [rows])
  const recentPlaces = useMemo(() => recentPlaceNames(rows), [rows])
  const metrics = useMemo(() => totals(personal, value => canonicalStatsSpecies(value).key), [personal])
  const hasExamples = rows.some(row => row.demo)
  const selectVisible = useMemo(() => createObservationSelector(showSamples ? rows : personal, journalSpeciesSearchText), [showSamples, rows, personal])
  const visible = useMemo(() => selectVisible(search, sort), [selectVisible, search, sort])
  const lastPage = Math.max(0, Math.ceil(visible.length / JOURNAL_PAGE_SIZE) - 1)
  // Clamp after deletion or restore; adding a record must not resurrect an old page.
  const currentPage = Math.min(journalPage, lastPage)
  if (journalPage !== currentPage) setJournalPage(currentPage)
  const pageStart = currentPage * JOURNAL_PAGE_SIZE
  const pageEnd = Math.min(visible.length, pageStart + JOURNAL_PAGE_SIZE)
  const uniqueTouched = metrics.species
  const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date())

  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus() }}>Skip to content</a>
    <aside className="sidebar" aria-label="TrailNote">
      <Brand />
      <div className="sidebar-nav"><span className="eyebrow">WORKSPACE</span><WorkspaceNav view={view} className="workspace-nav" /></div>
      <div className="sidebar-foot"><div className="side-note"><ShieldCheck size={20} aria-hidden /><span><strong>Yours by nature.</strong><small>Your journal lives on this device.</small></span></div><span className="side-version">TRAILNOTE · 01</span></div>
    </aside>
    <main className="main" id="main-content" tabIndex={-1}>
      <div className="topbar"><div className="mobile-brand"><Brand /></div><p className="crumb"><Compass size={16} aria-hidden /> {view === 'journal' ? 'Field journal' : view === 'map' ? 'Observation map' : views.find(item => item.id === view)?.title} <span>/</span> {dateLabel}</p>
        <button ref={topAddRef} className="primary top-add" type="button" disabled={loading || !!storageError} onClick={() => openEditor()}><Plus size={19} aria-hidden /> <span>New observation</span></button>
      </div>
      <WorkspaceNav view={view} className="workspace-nav mobile-workspace" />
      {storageError && <div className="empty-state storage-recovery" role="alert">
        <h2>Local storage is unavailable</h2><p>{storageError}</p>
        <button type="button" className="secondary" onClick={() => { setLoading(true); setStorageError(''); setStorageRetry(count => count + 1) }}>Retry local storage</button>
      </div>}
      {liveError && <div className="notice error">
        <p role="alert">TrailNote could not refresh local records. Showing the last loaded records.</p>
        <div className="inline-actions"><button type="button" className="secondary" onClick={() => setStorageRetry(count => count + 1)}>Retry live updates</button></div>
      </div>}
      {!storageError && view === 'journal' && <>
      <section className="hero" aria-labelledby="page-title">
        <FieldIllustration />
        <div className="hero-copy"><span className="eyebrow"><Sprout size={16} aria-hidden /> A FIELD JOURNAL FOR THE CURIOUS</span>
          <h1 id="page-title">Small wonders,<br/>well remembered.</h1>
          <p>A quiet place for birds, wild things, and the moments you notice them.</p>
        </div>
      </section>
      <section className="metrics" aria-label="Personal journal at a glance">
        {[{label:'Observations', value:metrics.observations, icon:Binoculars, shade:'fern'}, {label:'Species', value:metrics.species, icon:Leaf, shade:'moss'}, {label:'Places', value:metrics.places, icon:Footprints, shade:'sun'}].map(({label, value, icon:Icon, shade}) => <div className="metric" key={label}><span className={`metric-icon ${shade}`}><Icon size={20} aria-hidden /></span><div><strong>{loading ? '—' : value}</strong><span>{label}</span></div></div>)}
      </section>
      <section className="journal" aria-labelledby="journal-title">
        <div className="journal-heading"><div><span className="eyebrow">THE RECORD</span><h2 id="journal-title">Observations</h2></div><span className="journal-count">{loading ? 'Loading' : `${visible.length} ${visible.length === 1 ? 'entry' : 'entries'}`}</span></div>
        <div className="filters">
          <label className="search-box"><Search size={18} aria-hidden /><span className="sr-only">Search observations</span><input ref={searchRef} type="search" placeholder="Species, places, notes…" value={search} onChange={event => { setSearch(event.target.value); setJournalPage(0) }} /></label>
          <label className="sort-box"><ArrowDownWideNarrow size={18} aria-hidden /><span className="sr-only">Sort observations</span><select value={sort} onChange={event => { setSort(event.target.value as SortOrder); setJournalPage(0) }}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="species">Species A–Z</option></select></label>
        </div>
        {journalError && <p className="notice error" role="alert">{journalError}</p>}
        <p className="sr-only" aria-live="polite">{announce}</p>
        {loading ? <div className="empty-state" role="status">Opening your field journal…</div> : visible.length ? <>
          {lastPage > 0 && <nav className="journal-pages" aria-label="Observation pages">
            <p role="status" aria-atomic="true">Showing {pageStart + 1}–{pageEnd} of {visible.length}</p>
            <div className="journal-page-actions">
              <button type="button" className="secondary" aria-controls="journal-results" aria-disabled={currentPage === 0} onClick={() => { if (currentPage > 0) setJournalPage(currentPage - 1) }}><ChevronLeft size={16} aria-hidden />Previous</button>
              <button type="button" className="secondary" aria-controls="journal-results" aria-disabled={currentPage === lastPage} onClick={() => { if (currentPage < lastPage) setJournalPage(currentPage + 1) }}>Next<ChevronRight size={16} aria-hidden /></button>
            </div>
          </nav>}
          <div className="observation-list" id="journal-results">{visible.slice(pageStart, pageEnd).map(row => <ObservationCard key={row.id} row={row} onEdit={trigger => openEditor(row, trigger)} />)}</div>
        </> :
          <div className="empty-state"><span className="empty-icon"><Bird size={26} aria-hidden /></span>
          <h3>{search ? 'Nothing in this patch' : 'Every journal starts with a sighting.'}</h3>
          <p>{search ? 'Try another species, place, or word from your notes.' : 'A bird outside the window, a flower on your walk, a first visit to a new trail.'}</p>
          <div className="inline-actions">{search ? <button className="secondary" onClick={() => { setSearch(''); setJournalPage(0); searchRef.current?.focus() }}>Clear search</button> :
            <button className="primary" disabled={!!storageError} onClick={() => openEditor()}><Plus size={17} aria-hidden /> Add a sighting</button>}
          {!search && !hasExamples && <button className="plain-button" disabled={sampleBusy || !!storageError} onClick={() => void samples()}>Try sample entries</button>}</div></div>}
        {hasExamples && <div className="sample-banner"><p><strong>Sample records are not counted in your journal stats.</strong> {loadedDemo ? 'These are fictional sightings.' : ''}</p><div><button className="plain-button" onClick={() => { setShowSamples(!showSamples); setJournalPage(0) }}>{showSamples ? 'Hide samples' : 'Show samples'}</button> <button className="plain-button" disabled={sampleBusy} onClick={() => void samples(true)}>Remove samples</button></div></div>}
      </section>
      </>}
      {!storageError && loading && view !== 'journal' && <p className="notice" role="status">Opening your field journal…</p>}
      {!storageError && !loading && <Suspense fallback={<p className="notice" role="status">Opening workspace…</p>}>
        {view === 'map' && <MapView rows={personal} onObservation={(row) => openEditor(row)} />}
        {view === 'lists' && <ChecklistView observations={personal} />}
        {view === 'stats' && <StatsView observations={personal} />}
        {view === 'data' && <DataView />}
      </Suspense>}
      <footer className="main-footer"><span><ShieldCheck size={16} aria-hidden /> {storageError ? 'Local storage unavailable' : loading ? 'Checking local storage…' : 'Stored on this device'}</span>
        <OfflineStatus />
        {!storageError && !loading && <span>{uniqueTouched ? `${uniqueTouched} species noticed so far` : 'Made for paying attention.'}</span>}</footer>
    </main>
    {editor && <ObservationEditor row={editor.row} recentPlaces={recentPlaces} onClose={closeEditor} onConflict={() => {
      setStorageRetry(count => count + 1)
    }} onChanged={change => {
      setAnnounce(change === 'saved' ? 'Observation saved.' : 'Observation deleted.')
    }} />}
  </div>
}
