import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Archive, ArrowDownWideNarrow, Binoculars, Bird, BookOpen, Camera, ChartNoAxesColumnIncreasing, ChevronDown, Compass, Feather, Footprints, Leaf, ListChecks, Map as MapIcon, MapPin, Plus, Search, ShieldCheck, Sprout, X } from 'lucide-react'
import { db, loadJournal, removeExamples, seedExamples } from './db'
import { buildObservation, localDateTimeValue, MAX_PHOTOS, preparePhotos, selectObservations, totals, type Observation, type Photo, type SortOrder } from './model'
import { findTaxa } from './species'
import { canonicalStatsSpecies } from './stats'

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

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function PhotoView({ photo, alt }: { photo: Photo; alt: string }) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const url = URL.createObjectURL(photo.blob)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [photo])
  return <img ref={ref} alt={alt} loading="lazy" />
}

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

function ObservationCard({ row, onEdit }: { row: Observation; onEdit: () => void }) {
  const date = new Date(row.observedAt)
  return <article className="observation-card">
    <div className="observation-avatar">{row.photos[0] ? <PhotoView photo={row.photos[0]} alt="" /> : <Bird aria-hidden size={24} />}</div>
    <div className="observation-desc">
      <div className="observation-title"><h3><button className="row-title" onClick={onEdit}>{row.species}</button></h3>{row.demo && <span className="sample-chip">Sample</span>}</div>
      <div className="observation-meta">
        <span>{shortDate.format(date)} <span className="meta-dot">·</span> {timeFormat.format(date)}</span>
        {row.place && <span><MapPin size={14} aria-hidden />{row.place}</span>}
      </div>
      {row.notes && <p>{row.notes}</p>}
    </div>
    <div className="row-detail" aria-label={`${row.count} observed`}>{row.count}<small>seen</small></div>
  </article>
}

type JournalChange = { saved: Observation } | { deleted: string }

function ObservationEditor({ row, onClose, onChanged }: { row?: Observation; onClose: () => void; onChanged: (change: JournalChange) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [species, setSpecies] = useState(row?.species ?? '')
  const [photos, setPhotos] = useState<Photo[]>(row?.photos ?? [])
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const suggestions = useMemo(() => findTaxa(species), [species])
  const showSuggestions = suggestionsOpen && suggestions.length > 0
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close() }, [])
  function requestClose() {
    if (busy) return
    if (dirty) setConfirmClose(true)
    else onClose()
  }
  function chooseTaxon(name: string) {
    setSpecies(name); setDirty(true); setSuggestionsOpen(false); setActiveSuggestion(-1)
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(''); setBusy(true)
    const data = new FormData(event.currentTarget)
    const get = (key: string) => String(data.get(key) ?? '')
    try {
      const lat = get('latitude').trim(), lng = get('longitude').trim()
      if ((!lat && lng) || (lat && !lng)) throw new Error('Enter both latitude and longitude, or leave both blank.')
      const item = buildObservation({
        species, observedAt: get('date'), place: get('place'), count: Number(get('count')),
        notes: get('notes'), photos, coordinates: lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined,
      }, row)
      await db.observations.put(item)
      onChanged({ saved: item })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this observation.')
    } finally { setBusy(false) }
  }
  async function remove() {
    if (!row || busy) return
    setError(''); setBusy(true)
    try {
      await db.observations.delete(row.id)
      onChanged({ deleted: row.id })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete this observation.')
    } finally { setBusy(false) }
  }
  return <dialog ref={dialog} className="editor" aria-labelledby="editor-title" onCancel={event => { event.preventDefault(); requestClose() }}>
    <div className="editor-heading"><div><span className="eyebrow"><Feather aria-hidden size={14} /> IN THE FIELD</span><h2 id="editor-title">{row ? 'Edit observation' : 'New observation'}</h2></div>
    <button className="icon-button" type="button" aria-label="Close editor" onClick={requestClose}><X size={21} aria-hidden /></button></div>
    <form onSubmit={save} onChange={() => setDirty(true)}>
      <fieldset disabled={busy} className="editor-fields">
        <div className="species-field">
          <label htmlFor="species">Species <span aria-hidden>*</span></label>
          <input id="species" name="species" role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions} aria-controls="species-options"
            aria-activedescendant={showSuggestions && activeSuggestion >= 0 ? `taxon-${activeSuggestion}` : undefined}
            required maxLength={160} autoComplete="off" placeholder="e.g. Kingfisher, カワセミ, or an unknown bird"
            value={species} onFocus={() => setSuggestionsOpen(true)} onBlur={() => setSuggestionsOpen(false)}
            onChange={event => { setSpecies(event.target.value); setSuggestionsOpen(true); setActiveSuggestion(-1) }}
            onKeyDown={event => {
              if (!showSuggestions) return
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const direction = event.key === 'ArrowDown' ? 1 : -1; setActiveSuggestion(index => index < 0 ? (direction > 0 ? 0 : suggestions.length - 1) : (index + direction + suggestions.length) % suggestions.length) }
              if (event.key === 'Enter' && activeSuggestion >= 0) { event.preventDefault(); chooseTaxon(suggestions[activeSuggestion].common) }
              if (event.key === 'Escape') { event.preventDefault(); setSuggestionsOpen(false); setActiveSuggestion(-1) }
            }} />
          <ul id="species-options" role="listbox" aria-label="Species suggestions" className="suggestions" hidden={!showSuggestions}>
            {showSuggestions && suggestions.map((item, i) => <li id={`taxon-${i}`} key={item.scientific} role="option" aria-selected={i === activeSuggestion}
              onMouseDown={event => event.preventDefault()} onClick={() => chooseTaxon(item.common)}>
              <strong>{item.common}</strong><small>{item.scientific} · {item.japanese} · {item.chinese}</small>
            </li>)}
          </ul>
        </div>
        <div className="field-grid">
          <label>Date and time <span aria-hidden>*</span><input name="date" type="datetime-local" required defaultValue={localDateTimeValue(row ? new Date(row.observedAt) : undefined)} /></label>
          <label>Count <span aria-hidden>*</span><input name="count" type="number" min={1} max={999999} step={1} required defaultValue={row?.count ?? 1} /></label>
        </div>
        <label>Place<input name="place" maxLength={180} placeholder="Park, trail, or your own place name" defaultValue={row?.place ?? ''} /></label>
        <details className="coordinates" open={row?.coordinates ? true : undefined}>
          <summary><MapPin size={16} aria-hidden /> Coordinates <small>Optional</small><ChevronDown size={16} aria-hidden /></summary>
          <div className="field-grid"><label>Latitude<input name="latitude" type="number" min={-90} max={90} step="any" placeholder="35.6895" defaultValue={row?.coordinates?.lat} /></label>
          <label>Longitude<input name="longitude" type="number" min={-180} max={180} step="any" placeholder="139.6917" defaultValue={row?.coordinates?.lng} /></label></div>
        </details>
        <label>Field notes<textarea name="notes" rows={3} maxLength={7000} placeholder="Behavior, weather, a song you heard…" defaultValue={row?.notes ?? ''} /></label>
        <div className="photos"><div className="photo-heading"><strong>Photos</strong><small>{photos.length}/{MAX_PHOTOS} · up to 12 MB each</small></div>
          <label className="upload-button"><Camera size={17} aria-hidden /> Add photos<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif" multiple disabled={photos.length >= MAX_PHOTOS}
            onChange={event => {
              try { const added = preparePhotos(Array.from(event.target.files ?? []), photos.length); setPhotos(previous => [...previous, ...added]); setDirty(true); setError('') }
              catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add photos.') }
              event.target.value = ''
            }} /></label>
          {photos.length > 0 && <div className="photo-tray">{photos.map(photo => <div className="photo-tile" key={photo.id}><PhotoView photo={photo} alt={photo.name}/><button type="button" className="icon-button" aria-label={`Remove ${photo.name}`} onClick={() => { setPhotos(existing => existing.filter(item => item.id !== photo.id)); setDirty(true) }}><X size={13} aria-hidden /></button></div>)}</div>}
        </div>
      </fieldset>
      {error && <p role="alert" className="notice error">{error}</p>}
      {confirmClose && <div className="notice"><strong>Discard unsaved changes?</strong><div className="inline-actions"><button type="button" className="secondary" onClick={() => setConfirmClose(false)}>Keep editing</button><button type="button" className="danger" onClick={onClose}>Discard</button></div></div>}
      {confirmDelete && <div className="notice"><strong>Permanently delete this observation and its photos?</strong><div className="inline-actions"><button type="button" className="secondary" onClick={() => setConfirmDelete(false)}>Keep observation</button><button type="button" className="danger" disabled={busy} onClick={() => void remove()}>Delete observation</button></div></div>}
      <div className="editor-footer">{row && <button type="button" className="text-danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete</button>}<div className="inline-actions"><button type="button" className="secondary" onClick={requestClose}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Working…' : 'Save observation'}</button></div></div>
    </form>
  </dialog>
}

export default function App() {
  const [view, setView] = useState<View>(() => readView() ?? 'journal')
  const [rows, setRows] = useState<Observation[]>([])
  const [loading, setLoading] = useState(true)
  const [storageError, setStorageError] = useState('')
  const [editor, setEditor] = useState<{ row?: Observation } | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortOrder>('newest')
  const [showSamples, setShowSamples] = useState(true)
  const [sampleBusy, setSampleBusy] = useState(false)
  const [announce, setAnnounce] = useState('')
  const [loadedDemo, setLoadedDemo] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const navigate = () => {
      const next = readView()
      if (next) setView(next)
      else if (!window.location.hash) setView('journal')
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  async function refresh() { setRows(await loadJournal()); setStorageError('') }
  useEffect(() => {
    let active = true
    loadJournal().then(result => { if (active) setRows(result) }).catch(() => {
      if (active) setStorageError('Your browser could not open local storage. Check that this site can store data, then reload.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  async function samples(remove = false) {
    setSampleBusy(true); setAnnounce('')
    try {
      if (remove) await removeExamples()
      else { await seedExamples(); setShowSamples(true); setLoadedDemo(true) }
      await refresh()
      setAnnounce(remove ? 'Sample observations removed.' : 'Three sample observations added.')
    } catch {
      setStorageError('TrailNote could not change sample records. Your journal has not been intentionally modified.')
    } finally { setSampleBusy(false) }
  }

  const personal = useMemo(() => rows.filter(row => !row.demo), [rows])
  const metrics = useMemo(() => totals(personal, value => canonicalStatsSpecies(value).key), [personal])
  const hasExamples = rows.some(row => row.demo)
  const visible = selectObservations(showSamples ? rows : personal, search, sort)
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
        <button className="primary top-add" type="button" disabled={loading || !!storageError} onClick={() => setEditor({})}><Plus size={19} aria-hidden /> <span>New observation</span></button>
      </div>
      <WorkspaceNav view={view} className="workspace-nav mobile-workspace" />
      {view === 'journal' && <>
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
          <label className="search-box"><Search size={18} aria-hidden /><span className="sr-only">Search observations</span><input ref={searchRef} type="search" placeholder="Species, places, notes…" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <label className="sort-box"><ArrowDownWideNarrow size={18} aria-hidden /><span className="sr-only">Sort observations</span><select value={sort} onChange={event => setSort(event.target.value as SortOrder)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="species">Species A–Z</option></select></label>
        </div>
        {storageError && <p className="notice error" role="alert">{storageError}</p>}
        <p className="sr-only" aria-live="polite">{announce}</p>
        {loading ? <div className="empty-state" role="status">Opening your field journal…</div> : visible.length ? <div className="observation-list">{visible.map(row => <ObservationCard key={row.id} row={row} onEdit={() => setEditor({row})} />)}</div> :
          <div className="empty-state"><span className="empty-icon"><Bird size={26} aria-hidden /></span>
          <h3>{search ? 'Nothing in this patch' : 'Every journal starts with a sighting.'}</h3>
          <p>{search ? 'Try another species, place, or word from your notes.' : 'A bird outside the window, a flower on your walk, a first visit to a new trail.'}</p>
          <div className="inline-actions">{search ? <button className="secondary" onClick={() => { setSearch(''); searchRef.current?.focus() }}>Clear search</button> :
            <button className="primary" disabled={!!storageError} onClick={() => setEditor({})}><Plus size={17} aria-hidden /> Add a sighting</button>}
          {!search && !hasExamples && <button className="plain-button" disabled={sampleBusy || !!storageError} onClick={() => void samples()}>Try sample entries</button>}</div></div>}
        {hasExamples && <div className="sample-banner"><p><strong>Sample records are not counted in your journal stats.</strong> {loadedDemo ? 'These are fictional sightings.' : ''}</p><div><button className="plain-button" onClick={() => setShowSamples(!showSamples)}>{showSamples ? 'Hide samples' : 'Show samples'}</button> <button className="plain-button" disabled={sampleBusy} onClick={() => void samples(true)}>Remove samples</button></div></div>}
      </section>
      </>}
      <Suspense fallback={<p className="notice" role="status">Opening workspace…</p>}>
        {view === 'map' && <MapView rows={personal} onObservation={(row) => setEditor({ row })} />}
        {view === 'lists' && <ChecklistView observations={personal} />}
        {view === 'stats' && <StatsView observations={personal} />}
        {view === 'data' && <DataView onChanged={refresh} />}
      </Suspense>
      <footer className="main-footer"><span><ShieldCheck size={16} aria-hidden /> Stored on this device</span><span>{uniqueTouched ? `${uniqueTouched} species noticed so far` : 'Made for paying attention.'}</span></footer>
    </main>
    {editor && <ObservationEditor row={editor.row} onClose={() => setEditor(null)} onChanged={change => {
      setRows(existing => 'saved' in change ? [...existing.filter(item => item.id !== change.saved.id), change.saved] : existing.filter(item => item.id !== change.deleted))
      setAnnounce('saved' in change ? 'Observation saved.' : 'Observation deleted.')
    }} />}
  </div>
}
