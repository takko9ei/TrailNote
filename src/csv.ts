import { db, type TrailDatabase } from './db'
import { normalizeSearch, type Observation } from './model'
import { validateObservationFields } from './backup'
import { bothObservationLimits, keepExistingCopies, MAX_BACKUP_OBSERVATIONS, MAX_CSV_BYTES, MAX_CSV_ROWS } from './portableLimits'
export { MAX_CSV_BYTES, MAX_CSV_ROWS } from './portableLimits'

export const CSV_COLUMNS = ['species', 'observed_at', 'count', 'place', 'latitude', 'longitude', 'notes'] as const
const allowedTypes = new Set(['', 'text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel', 'application/octet-stream'])
const formulaPrefix = /^(?:[\t\r\n]|[\s\u0000-\u001F\u007F]*[=+\-@＝＋－＠])/
type Column = typeof CSV_COLUMNS[number]
interface ParsedRow { values: string[]; line: number }
export interface CsvPreview {
  candidates: { line: number; observation: Observation }[]
  issues: { line: number; message: string }[]
  rows: number
  duplicates: number
}

function safeText(value: string) {
  return value.startsWith("'") || formulaPrefix.test(value) ? "'" + value : value
}
function recoverText(value: string) {
  return value.startsWith("'") && (value[1] === "'" || formulaPrefix.test(value.slice(1))) ? value.slice(1) : value
}
function quote(value: string) { return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value }

/** Plain UTF-8 template; textual formula prefixes are safely escaped and reversible. */
export function createCsv(rows: readonly Observation[], includeCoordinates = false): string {
  const encoded: string[] = []
  for (const r of rows) {
    if (r.demo) continue
    encoded.push([
      safeText(r.species), r.observedAt, String(r.count), safeText(r.place),
      includeCoordinates ? String(r.coordinates?.lat ?? '') : '',
      includeCoordinates ? String(r.coordinates?.lng ?? '') : '', safeText(r.notes),
    ].map(quote).join(','))
  }
  return '\uFEFF' + [CSV_COLUMNS.join(','), ...encoded].join('\r\n') + '\r\n'
}
export async function exportCsv(includeCoordinates = false, database: TrailDatabase = db): Promise<Blob> {
  const personal = (await database.observations.toArray()).filter(row => !row.demo)
  const backupHint = 'Use Check backup size to see whether a full JSON backup fits its limits: 10,000 observations, 1,000 checklists, and 128 MiB.'
  if (personal.length > MAX_CSV_ROWS) {
    const fallback = personal.length > MAX_BACKUP_OBSERVATIONS ? bothObservationLimits : backupHint
    throw new Error(`This journal exceeds the 10,000-row CSV limit. ${fallback} ${keepExistingCopies}`)
  }
  const result = new Blob([createCsv(personal, includeCoordinates)], { type: 'text/csv;charset=utf-8' })
  if (result.size > MAX_CSV_BYTES) throw new Error(`This export exceeds the 8 MiB CSV limit. ${backupHint} ${keepExistingCopies}`)
  return result
}

/** Handles commas, escaped quotes, CRLF and embedded newlines, with source line numbers. */
function decodeRows(raw: string): ParsedRow[] {
  const text = raw.replace(/^\uFEFF/, '')
  const rows: ParsedRow[] = []
  let mode: 'start' | 'plain' | 'quoted' | 'closed' = 'start'
  let value = '', values: string[] = [], line = 1, rowStart = 1
  const pushValue = () => { values.push(value); value = ''; mode = 'start' }
  const pushRow = () => {
    pushValue()
    if (values.length !== 1 || values[0].trim()) rows.push({ line: rowStart, values })
    if (rows.length > MAX_CSV_ROWS + 1) throw new Error('A CSV can contain at most 10,000 observation rows.')
    values = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const newline = c === '\r' || c === '\n'
    if (mode === 'quoted') {
      if (c === '"') {
        if (text[i + 1] === '"') { value += '"'; i++ } else mode = 'closed'
      } else if (newline) {
        value += c
        if (c === '\r' && text[i + 1] === '\n') { value += '\n'; i++ }
        line++
      } else value += c
      continue
    }
    if (c === ',') {
      pushValue()
      if (values.length > CSV_COLUMNS.length) throw new Error(`Too many columns on line ${rowStart}.`)
    } else if (newline) {
      pushRow()
      if (c === '\r' && text[i + 1] === '\n') i++
      line++; rowStart = line
    } else if (c === '"' && mode === 'start') mode = 'quoted'
    else {
      if (c === '"' || mode === 'closed') throw new Error(`Malformed CSV quotation on line ${line}.`)
      value += c; mode = 'plain'
    }
  }
  if (mode === 'quoted') throw new Error(`Unclosed quoted field starting on line ${rowStart}.`)
  if (mode !== 'start' || values.length) pushRow()
  return rows
}

/** Non-coordinate identity shared by precise and privacy-redacted rows. */
export function csvFingerprint(row: Observation): string {
  return JSON.stringify([normalizeSearch(row.species), row.observedAt, row.count, normalizeSearch(row.place), row.notes])
}
function selectNewCsvEntries<T extends { observation: Observation }>(incoming: readonly T[], existing: readonly Observation[]): T[] {
  const base = new Set<string>()
  const precise = new Map<string, Set<string>>()
  const coordinateKey = ({ lat, lng }: NonNullable<Observation['coordinates']>) => JSON.stringify([lat, lng])
  function remember(key: string, coordinates?: Observation['coordinates']) {
    base.add(key)
    if (!coordinates) return
    let pairs = precise.get(key)
    if (!pairs) precise.set(key, pairs = new Set())
    pairs.add(coordinateKey(coordinates))
  }
  for (const row of existing) if (!row.demo) remember(csvFingerprint(row), row.coordinates)
  const staged = incoming.map(item => ({ item, key: csvFingerprint(item.observation) }))
  // Favor valid explicit rows within the input regardless of file order.
  const incomingPrecise = new Set(staged.flatMap(({ item, key }) => item.observation.coordinates ? [key] : []))
  const accepted: T[] = []
  for (const { item, key } of staged) {
    const { coordinates } = item.observation
    const duplicate = coordinates
      ? precise.get(key)?.has(coordinateKey(coordinates))
      : base.has(key) || incomingPrecise.has(key)
    if (duplicate) continue
    remember(key, coordinates)
    accepted.push(item)
  }
  return accepted
}
function parseCoordinate(value: string, label: string): number {
  if (!/^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?$/i.test(value)) throw new Error(`Use a decimal number for ${label}.`)
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error(`Use a finite decimal number for ${label}.`)
  return n
}
export function previewCsv(raw: string, existing: readonly Observation[] = []): CsvPreview {
  const [header, ...rows] = decodeRows(raw)
  const labels = header?.values.map(value => value.trim().toLowerCase()) as Column[] | undefined
  if (!labels?.includes('species') || !labels.includes('observed_at') || new Set(labels).size !== labels.length ||
      labels.some(label => !CSV_COLUMNS.includes(label))) throw new Error('Use a TrailNote CSV header with unique columns including species and observed_at.')
  const index = new Map(labels.map((label, n) => [label, n]))
  const valid: CsvPreview['candidates'] = []
  const result: CsvPreview = { candidates: [], issues: [], rows: rows.length, duplicates: 0 }
  for (const row of rows) {
    const val = (column: Column) => row.values[index.get(column) ?? -1] ?? ''
    try {
      if (row.values.length !== index.size) throw new Error('The number of cells differs from the header.')
      const lat = val('latitude').trim(), lng = val('longitude').trim()
      if (!!lat !== !!lng) throw new Error('Supply both coordinates or leave both blank.')
      const count = val('count').trim() || '1'
      if (!/^\d+$/.test(count)) throw new Error('Count must be a whole number from 1 to 999,999.')
      const observation: Observation = { ...validateObservationFields({
        id: crypto.randomUUID(), species: recoverText(val('species')), observedAt: val('observed_at'),
        count: Number(count), place: recoverText(val('place')), notes: recoverText(val('notes')),
        updatedAt: new Date().toISOString(),
        coordinates: lat && lng ? { lat: parseCoordinate(lat, 'latitude'), lng: parseCoordinate(lng, 'longitude') } : undefined,
      }), photos: [] }
      valid.push({ line: row.line, observation })
    } catch (cause) {
      result.issues.push({ line: row.line, message: cause instanceof Error ? cause.message : 'Invalid observation.' })
    }
  }
  result.candidates = selectNewCsvEntries(valid, existing)
  result.duplicates = valid.length - result.candidates.length
  return result
}
export async function readCsvFile(file: File, database: TrailDatabase = db): Promise<CsvPreview> {
  if (!/\.csv$/i.test(file.name) || !allowedTypes.has(file.type)) throw new Error('Choose a TrailNote CSV file (.csv).')
  if (!file.size || file.size > MAX_CSV_BYTES) throw new Error('CSV files must be from 1 byte to 8 MiB.')
  let text: string
  try { text = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer()) }
  catch { throw new Error('This CSV is not valid UTF-8 text.') }
  return previewCsv(text, await database.observations.toArray())
}

/** Append a validated preview. Recheck uniqueness inside the write transaction. */
export async function appendCsv(preview: CsvPreview, database: TrailDatabase = db): Promise<{ added: number; skipped: number }> {
  return database.transaction('rw', database.observations, async () => {
    const records = selectNewCsvEntries(preview.candidates, await database.observations.toArray()).map(({ observation }) => observation)
    await database.observations.bulkAdd(records)
    return { added: records.length, skipped: preview.candidates.length - records.length }
  })
}
