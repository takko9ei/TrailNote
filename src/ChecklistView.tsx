import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { liveQuery } from 'dexie'
import { Archive, Binoculars, Check, ClipboardList, Leaf, Plus, X } from 'lucide-react'
import type { Observation } from './model'
import { findTaxa } from './species'
import {
  addChecklistSpecies, archiveChecklist, checklistSpeciesKey, createChecklist, deleteChecklist, journalSpeciesKeys,
  loadStoredChecklists, MAX_CHECKLIST_NAME, MAX_CHECKLIST_SPECIES, removeChecklistSpecies, renameChecklist,
  setChecklistCompletion, type StoredChecklist,
} from './checklists'
import './checklists.css'

export interface ChecklistViewProps { observations: readonly Observation[] }

export function ChecklistView({ observations }: ChecklistViewProps) {
  const [lists, setLists] = useState<StoredChecklist[]>([])
  const [loading, setLoading] = useState(true)
  const [storageIssue, setStorageIssue] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingCompletion, setPendingCompletion] = useState<{ listId: string; itemId: string; checked: boolean }>()
  const [openId, setOpenId] = useState<string>()
  const [tab, setTab] = useState<'active' | 'archive'>('active')
  const [newName, setNewName] = useState('')
  const [species, setSpecies] = useState('')
  const [renameSnapshot, setRenameSnapshot] = useState<StoredChecklist>()
  const [speciesSnapshot, setSpeciesSnapshot] = useState<StoredChecklist>()
  const [renameTo, setRenameTo] = useState('')
  const [deleting, setDeleting] = useState<StoredChecklist>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const storageAttempt = useRef(false)
  const seen = useMemo(() => journalSpeciesKeys(observations), [observations])
  const shown = lists.filter(list => list.archived === (tab === 'archive'))
  const draftList = renameSnapshot ?? speciesSnapshot
  // Reactive archive/removal must never move a typed draft to a fallback list.
  const current = draftList
    ? shown.find(list => list.id === draftList.id && list.localLineage === draftList.localLineage) ?? draftList
    : shown.find(list => list.id === openId) ?? shown[0]
  const completed = current?.items.filter(item => item.completed).length ?? 0
  const suggestions = useMemo(() => findTaxa(species).slice(0, 6), [species])

  useEffect(() => {
    const sub = liveQuery(() => loadStoredChecklists()).subscribe({
      next: output => { setLists(output); setLoading(false); setStorageIssue('') },
      error: () => { setStorageIssue('This browser could not open the checklist store. Check that site storage is allowed, then reload.'); setLoading(false) },
    })
    return () => sub.unsubscribe()
  }, [])
  useEffect(() => {
    const el = deleteDialog.current
    if (deleting && el && !el.open) el.showModal()
    if (!deleting && el?.open) el.close()
    return () => { if (el?.open) el.close() }
  }, [deleting])

  async function run(action: () => Promise<unknown>, success: string, then?: () => void) {
    if (storageAttempt.current) return
    storageAttempt.current = true
    setBusy(true); setError(''); setMessage('')
    try {
      await action()
      if (then) then()
      setMessage(success)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'TrailNote could not save that change. Please try again.')
    } finally { storageAttempt.current = false; setBusy(false) }
  }

  function pick(id: string) { setOpenId(id); setRenameSnapshot(undefined); setSpeciesSnapshot(undefined); setSpecies(''); setError('') }
  function changeTab(next: typeof tab) { setTab(next); pick('') }
  function makeList(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      const list = await createChecklist(newName)
      setNewName(''); setTab('active'); pick(list.id)
    }, 'Checklist created.')
  }
  function addSpecies(event: FormEvent) {
    event.preventDefault()
    if (!speciesSnapshot) return
    void run(() => addChecklistSpecies(speciesSnapshot.id, species, undefined, speciesSnapshot), 'Species added to the checklist.', () => {
      setSpecies(''); setSpeciesSnapshot(undefined); setOpenId(speciesSnapshot.id)
    })
  }
  function toggleCompletion(original: StoredChecklist, itemId: string, checked: boolean) {
    if (storageAttempt.current) return
    setPendingCompletion({ listId: original.id, itemId, checked })
    void run(() => setChecklistCompletion(original.id, itemId, checked, undefined, original),
      'Checklist progress saved.').finally(() => setPendingCompletion(undefined))
  }
  function saveName(event: FormEvent) {
    event.preventDefault()
    if (!renameSnapshot) return
    void run(() => renameChecklist(renameSnapshot.id, renameTo, undefined, renameSnapshot), 'Checklist renamed.', () => {
      setRenameSnapshot(undefined); setOpenId(renameSnapshot.id)
    })
  }

  return <section className="tn-checklists" aria-labelledby="checklists-heading">
    <header className="tn-list-hero">
      <div><span className="eyebrow"><Leaf size={14} aria-hidden /> FIELD PLANNING</span><h1 id="checklists-heading">Checklists</h1>
        <p>Keep track of the species you hope to see, from a morning walk to a season-long list.</p></div>
      <ClipboardList className="tn-list-mark" size={72} strokeWidth={1.1} aria-hidden />
    </header>
    <p role="status" className="sr-only">{message}</p>
    {(storageIssue || (error && !deleting)) && <p className="notice error" role="alert">{storageIssue || error}</p>}
    {!storageIssue && <div className="tn-checklist-grid">
      <aside className="tn-list-index" aria-label="Your checklist collection">
        <div className="tn-section-label">YOUR LISTS</div>
        <nav className="tn-list-tabs" aria-label="Checklist visibility">
          <button type="button" aria-pressed={tab === 'active'} onClick={() => changeTab('active')}>Active <span>{lists.filter(list => !list.archived).length}</span></button>
          <button type="button" aria-pressed={tab === 'archive'} onClick={() => changeTab('archive')}>Archived <span>{lists.filter(list => list.archived).length}</span></button>
        </nav>
        {loading ? <p role="status">Opening checklists…</p> :
          <ul className="tn-list-picker">{shown.map(list => {
            const count = list.items.filter(item => item.completed).length
            return <li key={list.id}><button type="button" aria-pressed={current?.id === list.id} onClick={() => pick(list.id)}>
              <span>{list.name}</span><small aria-label={`${count} of ${list.items.length} complete`}>{count}/{list.items.length}</small>
            </button></li>
          })}</ul>}
        {!loading && shown.length === 0 && <p className="tn-list-muted">{tab === 'archive' ? 'No archived lists.' : 'No active lists yet.'}</p>}
        <form className="tn-list-create" onSubmit={makeList}>
          <label htmlFor="tn-new-checklist">New checklist</label>
          <input id="tn-new-checklist" placeholder="e.g. Winter river birds" value={newName} onChange={event => setNewName(event.target.value)} maxLength={MAX_CHECKLIST_NAME} required />
          <button className="primary" type="submit" disabled={busy || loading || !newName.trim()}><Plus size={17} aria-hidden /> Create list</button>
        </form>
      </aside>
      {!current && !loading && <div className="tn-list-card tn-list-empty">
        <ClipboardList size={33} aria-hidden />
        <h2>{tab === 'archive' ? 'Nothing in the archive' : 'Make a list for your next outing'}</h2>
        <p>{tab === 'archive' ? 'Archive keeps finished lists available without crowding your active collection.' : 'Name a checklist, add species, and mark the ones you see. Checklist progress is separate from your field journal.'}</p>
      </div>}
      {current && <article className="tn-list-card" aria-labelledby="tn-current-list">
        <div className="tn-list-detail-head">
          <div>
            <span className="tn-section-label">{current.archived ? 'ARCHIVED CHECKLIST' : 'FIELD CHECKLIST'}</span>
            <h2 id="tn-current-list">{current.name}</h2>
            <p className="tn-list-muted">{completed} of {current.items.length} complete</p>
          </div>
          <div className="tn-list-actions">
            {current.archived ? <button className="secondary" type="button" disabled={busy} onClick={() => void run(() => archiveChecklist(current.id, false, undefined, current), 'Checklist restored.', () => { setTab('active'); pick(current.id) })}>Restore</button>
              : <><button className="secondary" type="button" disabled={busy || !!renameSnapshot} onClick={() => { setRenameTo(current.name); setRenameSnapshot(current) }}>Rename</button>
                <button className="secondary" type="button" disabled={busy} onClick={() => void run(() => archiveChecklist(current.id, true, undefined, current), 'Checklist archived.', () => pick(''))}><Archive size={16} aria-hidden /> Archive</button></>}
            <button className="text-danger" type="button" disabled={busy} onClick={() => { setError(''); setDeleting(current) }}>Delete list</button>
          </div>
        </div>
        {current.items.length > 0 && <progress className="tn-list-progress" max={current.items.length} value={completed} aria-label="Checklist completion" />}
        {renameSnapshot && <form className="tn-list-inline" onSubmit={saveName}>
          <div><label htmlFor="tn-rename-checklist">Checklist name</label><input id="tn-rename-checklist" value={renameTo} maxLength={MAX_CHECKLIST_NAME} onChange={event => setRenameTo(event.target.value)} autoFocus required /></div>
          <button className="primary" type="submit" disabled={busy || !renameTo.trim()}>Save name</button>
          <button className="secondary" type="button" onClick={() => { setRenameSnapshot(undefined); setError('') }}>Cancel</button>
        </form>}
        {current.items.length === 0 && <p className="tn-list-empty-row">No species on this checklist yet.</p>}
        <ul className="tn-list-species" aria-label="Species on this checklist">
          {current.items.map(item => <li key={item.id}>
            <label className="tn-list-tick">
              <input type="checkbox" checked={pendingCompletion?.listId === current.id && pendingCompletion.itemId === item.id ? pendingCompletion.checked : item.completed} disabled={busy || current.archived}
                onChange={event => toggleCompletion(current, item.id, event.currentTarget.checked)} />
              <span>{item.species}</span>
            </label>
            <div className="tn-list-trailing">
              {seen.has(checklistSpeciesKey(item.species)) && <span className="tn-seen"><Binoculars size={15} aria-hidden /> In your journal</span>}
              {!current.archived && <button className="tn-list-remove" type="button" disabled={busy} aria-label={`Remove ${item.species} from checklist`} onClick={() => void run(() => removeChecklistSpecies(current.id, item.id, undefined, current), 'Species removed from the checklist.')}><X size={18} aria-hidden /></button>}
            </div>
          </li>)}
        </ul>
        {!current.archived && <form className="tn-list-inline" onSubmit={addSpecies}>
          <div><label htmlFor="tn-add-checklist-species">Add a species</label>
            <input id="tn-add-checklist-species" list="tn-checklist-species-options" placeholder="Search species or enter a new name" autoComplete="off"
              value={species} maxLength={MAX_CHECKLIST_SPECIES} onChange={event => {
                const value = event.target.value
                setSpecies(value)
                if (value && !speciesSnapshot) setSpeciesSnapshot(current)
                else if (!value) setSpeciesSnapshot(undefined)
              }} required />
            <datalist id="tn-checklist-species-options">{suggestions.map(taxon => <option value={taxon.common} key={taxon.scientific}>{taxon.scientific} · {taxon.japanese} · {taxon.chinese}</option>)}</datalist>
          </div>
          <button className="primary" type="submit" disabled={busy || !species.trim()}><Plus size={17} aria-hidden /> Add species</button>
        </form>}
        <p className="tn-list-foot"><Check size={15} aria-hidden /> Checkmarks are yours to set. Journal sightings appear as a hint.</p>
      </article>}
    </div>}
    <dialog ref={deleteDialog} className="tn-list-confirm" aria-labelledby="tn-delete-title"
      onCancel={event => { event.preventDefault(); if (!busy) setDeleting(undefined) }}>
      <h2 id="tn-delete-title">Delete this checklist?</h2>
      {deleting && <p><strong>{deleting.name}</strong>: this deletes the list and its checkmarks. Your observation records are not affected.</p>}
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="tn-list-actions">
        <button type="button" className="secondary" autoFocus disabled={busy} onClick={() => setDeleting(undefined)}>Keep list</button>
        <button type="button" className="danger" disabled={busy} onClick={() => {
          if (deleting) void run(() => deleteChecklist(deleting.id, undefined, deleting), 'Checklist deleted.', () => { setDeleting(undefined); pick('') })
        }}>Permanently delete list</button>
      </div>
    </dialog>
  </section>
}

export default ChecklistView
