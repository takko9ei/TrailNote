import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Archive, Download, FileSpreadsheet, LockKeyhole, Upload } from 'lucide-react'
import { BackupLimitError, backupSizeSummary, exportBackup, formatBackupBytes, inspectBackupSize, inspectRestoreTarget, readBackupFile, restoreBackup, type BackupPreview, type RestoreTarget } from './backup'
import { appendCsv, createCsv, exportCsv, readCsvFile, type CsvPreview } from './csv'
import StorageStatus from './StorageStatus'
import './data.css'

type Staged = { format: 'backup'; file: string; preview: BackupPreview } | { format: 'csv'; file: string; preview: CsvPreview }

function download(payload: Blob, name: string) {
  const url = URL.createObjectURL(payload)
  const link = document.createElement('a')
  link.href = url; link.download = name
  document.body.append(link)
  try { link.click() }
  finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 3000)
  }
}
const countLabel = (count: number, singular: string, plural = singular + 's') => count === 1 ? singular : plural
const day = () => new Date().toISOString().slice(0, 10)

export function DataView() {
  const [selected, setSelected] = useState<Staged>()
  const [confirmed, setConfirmed] = useState(false)
  const [coordinates, setCoordinates] = useState(false)
  const [current, setCurrent] = useState<RestoreTarget>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const review = useRef<HTMLElement>(null)
  const backupInput = useRef<HTMLInputElement>(null)
  const csvInput = useRef<HTMLInputElement>(null)
  const returnTo = useRef<Staged['format']>(undefined)

  useEffect(() => {
    if (selected) review.current?.focus()
  }, [selected])
  useLayoutEffect(() => {
    if (selected || busy || !returnTo.current) return
    const input = returnTo.current === 'backup' ? backupInput.current : csvInput.current
    returnTo.current = undefined
    if (document.activeElement === document.body) input?.focus()
  }, [selected, busy])

  async function perform(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true; setBusy(true); setStatus(''); setError('')
    try { await action() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'TrailNote could not complete the file operation.') }
    finally { pending.current = false; setBusy(false) }
  }

  function selectFile(kind: Staged['format'], file?: File) {
    if (!file) return
    setSelected(undefined); setConfirmed(false)
    void perform(async () => {
      if (kind === 'backup') {
        const preview = await readBackupFile(file)
        const counts = await inspectRestoreTarget()
        setCurrent(counts)
        setSelected({ format: kind, file: file.name, preview })
      } else setSelected({ format: kind, file: file.name, preview: await readCsvFile(file) })
    })
  }

  function dismiss() {
    if (selected) returnTo.current = selected.format
    setSelected(undefined); setConfirmed(false); setError(''); setStatus('Import preview discarded. No records changed.')
  }

  function saveImport() {
    if (!selected || (selected.format === 'backup' && !confirmed)) return
    void perform(async () => {
      const pane = review.current
      const beganInReview = document.activeElement === document.body || pane?.contains(document.activeElement)
      let focusedOutside = false
      const followFocus = (event: FocusEvent) => {
        if (event.target instanceof Node && event.target !== document.body && !pane?.contains(event.target)) focusedOutside = true
      }
      // A browser may blur the disabled Apply button to body. Distinguish that
      // from the user actually moving focus to a control outside the preview.
      document.addEventListener('focusin', followFocus)
      try {
        let message = ''
        if (selected.format === 'backup') {
          try {
            await restoreBackup(selected.preview, undefined, current)
          } catch (cause) {
            if (cause instanceof Error && cause.name === 'AbortError') {
              throw new Error('Restore was interrupted. Your existing observations, photos, and checklists were not changed. To try again, select “Replace with this backup” below.')
            }
            throw cause
          }
          const { observations, checklists } = selected.preview
          message = `Restored ${observations.length} ${countLabel(observations.length, 'observation')} and ${checklists.length} ${countLabel(checklists.length, 'checklist')}.`
        } else {
          const { added, skipped } = await appendCsv(selected.preview)
          const duplicates = selected.preview.duplicates + skipped
          const invalid = selected.preview.issues.length
          message = `Imported ${added} new ${countLabel(added, 'observation')}. Skipped ${duplicates} ${countLabel(duplicates, 'duplicate')} and ${invalid} invalid ${countLabel(invalid, 'row')}.`
        }
        if (pane?.contains(document.activeElement) || (beganInReview && !focusedOutside && document.activeElement === document.body)) {
          returnTo.current = selected.format
        }
        setSelected(undefined); setConfirmed(false)
        setStatus(message)
      } finally {
        document.removeEventListener('focusin', followFocus)
      }
    })
  }

  return <section className="tn-data" aria-labelledby="data-heading">
    <header className="tn-data-hero">
      <div><span className="eyebrow"><LockKeyhole size={14} aria-hidden /> YOUR FIELD RECORDS</span>
        <h1 id="data-heading">Data &amp; backups</h1>
        <p>Take your journal with you. TrailNote reads and writes these files on this device; it does not upload them.</p></div>
      <Archive className="tn-data-hero-mark" size={63} strokeWidth={1.2} aria-hidden />
    </header>
    <div className="tn-data-tiles" aria-busy={busy}>
      <article className="tn-data-card">
        <span className="tn-data-icon"><Archive size={21} aria-hidden /></span>
        <h2>Full backup</h2>
        <p>Keep observations, exact coordinates, original photo files, and checklists together. Restoring replaces all personal observations and checklists on this device; sample entries stay separate.</p>
        <p className="tn-data-tip">Backups may include private places and original photo metadata. Store them somewhere you trust.</p>
        <div className="tn-data-buttons">
          <button type="button" className="primary" disabled={busy} onClick={() => void perform(async () => {
            const backup = await exportBackup()
            download(backup, `trailnote-backup-${day()}.json`)
            setStatus(`Backup file prepared for download. Full backup size: ${formatBackupBytes(backup.size)}.`)
          })}><Download size={16} aria-hidden /> Download backup</button>
          <label className={`secondary tn-data-file${busy ? ' tn-data-file-disabled' : ''}`}><Upload size={16} aria-hidden /> Open backup<input ref={backupInput} type="file" disabled={busy} accept=".json,application/json" onChange={event => {
            const input = event.currentTarget; selectFile('backup', input.files?.[0]); input.value = ''
          }} /></label>
        </div>
        <button type="button" className="plain-button tn-data-template" disabled={busy} onClick={() => void perform(async () => {
          const size = await inspectBackupSize()
          if (!size.fits) throw new BackupLimitError(size)
          setStatus(backupSizeSummary(size))
        })}>Check backup size</button>
        <small>TrailNote JSON, up to 128 MiB.</small>
      </article>
      <article className="tn-data-card">
        <span className="tn-data-icon tn-data-icon-csv"><FileSpreadsheet size={21} aria-hidden /></span>
        <h2>Spreadsheet CSV</h2>
        <p>Export observations for a spreadsheet or append rows from a TrailNote CSV. Duplicate rows are skipped. CSV does not include photos, original record IDs, or checklists.</p>
        <label className="tn-data-check"><input type="checkbox" checked={coordinates} disabled={busy} onChange={event => setCoordinates(event.currentTarget.checked)} />
          Include exact latitude and longitude in CSV exports</label>
        <div className="tn-data-buttons">
          <button type="button" className="primary" disabled={busy} onClick={() => void perform(async () => {
            download(await exportCsv(coordinates), `trailnote-observations-${day()}.csv`)
            setStatus('CSV prepared for download.')
          })}><Download size={16} aria-hidden /> Download CSV</button>
          <label className={`secondary tn-data-file${busy ? ' tn-data-file-disabled' : ''}`}><Upload size={16} aria-hidden /> Open CSV<input ref={csvInput} type="file" disabled={busy} accept=".csv,text/csv" onChange={event => {
            const input = event.currentTarget; selectFile('csv', input.files?.[0]); input.value = ''
          }} /></label>
        </div>
        <button type="button" className="plain-button tn-data-template" disabled={busy} onClick={() => {
          download(new Blob([createCsv([])], {type:'text/csv;charset=utf-8'}), 'trailnote-template.csv')
          setStatus('CSV template prepared for download.')
        }}>Download blank template</button>
        <small>UTF-8 CSV, up to 8 MiB. Always review place names and notes before sharing.</small>
      </article>
    </div>
    {busy && <p role="status" className="tn-data-feedback">Working with your local files…</p>}
    {status && <p role="status" className="tn-data-feedback">{status}</p>}
    {error && <p role="alert" className="notice error">{error}</p>}
    {selected && <section className="tn-data-review" tabIndex={-1} ref={review} aria-labelledby="tn-review-heading">
      <span className="eyebrow">NOT YET APPLIED</span>
      <h2 id="tn-review-heading">{selected.format === 'backup' ? 'Review backup restore' : 'Review CSV import'}</h2>
      <p className="tn-data-filename">{selected.file}</p>
      {selected.format === 'backup' ? <>
        <div className="tn-data-preview-stats">
          <span><strong>{selected.preview.observations.length}</strong> {countLabel(selected.preview.observations.length, 'observation')}</span>
          <span><strong>{selected.preview.photoCount}</strong> original {countLabel(selected.preview.photoCount, 'photo')}</span>
          <span><strong>{selected.preview.checklists.length}</strong> {countLabel(selected.preview.checklists.length, 'checklist')}</span>
        </div>
        <p className="tn-data-warning"><strong>Replacement cannot be undone here.</strong> The backup will replace {current?.observations ?? 'current'} personal observations and {current?.lists ?? 'current'} checklists stored on this device. If in doubt, download your current backup first.</p>
        <p className="tn-data-tip">Backup created: {new Date(selected.preview.exportedAt).toLocaleString()}</p>
        <label className="tn-data-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.currentTarget.checked)} /> I understand that restore replaces my current journal data.</label>
      </> : <>
        <div className="tn-data-preview-stats">
          <span><strong>{selected.preview.candidates.length}</strong> new {countLabel(selected.preview.candidates.length, 'row')}</span>
          <span><strong>{selected.preview.duplicates}</strong> {countLabel(selected.preview.duplicates, 'duplicate')}</span>
          <span><strong>{selected.preview.issues.length}</strong> invalid {countLabel(selected.preview.issues.length, 'row')}</span>
        </div>
        <p>Existing observations are never replaced. When species, time, count, place and notes match, rows with different coordinates are kept. A row with no coordinates is skipped if a matching observation already exists or is in this file.</p>
        {selected.preview.candidates.length > 0 && <ul className="tn-data-samples" aria-label="First rows to import">
          {selected.preview.candidates.slice(0,5).map(({ line, observation }) => <li key={line}><span><strong>{observation.species}</strong> {observation.place && <span>· {observation.place}</span>}</span><time dateTime={observation.observedAt}>{new Date(observation.observedAt).toLocaleDateString()}</time></li>)}
        </ul>}
        {selected.preview.issues.length > 0 && <details className="tn-data-issues">
          <summary>See invalid rows</summary>
          <ul>{selected.preview.issues.slice(0,10).map(({ line, message }) => <li key={line}>Line {line}: {message}</li>)}</ul>
          {selected.preview.issues.length > 10 && <p>Showing the first 10 errors.</p>}
        </details>}
      </>}
      <div className="tn-data-buttons">
        <button type="button" className="secondary" onClick={dismiss} disabled={busy}>Cancel preview</button>
        <button type="button" className={selected.format === 'backup' ? 'danger' : 'primary'} onClick={saveImport}
          disabled={busy || (selected.format === 'backup' ? !confirmed : selected.preview.candidates.length === 0)}>
          {selected.format === 'backup' ? 'Replace with this backup' : `Import ${selected.preview.candidates.length} new ${countLabel(selected.preview.candidates.length, 'row')}`}
        </button>
      </div>
    </section>}
    <StorageStatus />
  </section>
}

export default DataView
