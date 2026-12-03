import { validateChecklist, replaceAllChecklists, type Checklist } from './checklists'
import { db, type TrailDatabase } from './db'
import { MAX_PHOTOS, MAX_PHOTO_BYTES, normalizeSearch, type Observation, type Photo } from './model'

export const BACKUP_FORMAT = 'trailnote-backup'
export const BACKUP_VERSION = 1
export const MAX_BACKUP_BYTES = 128 * 1024 * 1024
export const MAX_BACKUP_OBSERVATIONS = 10_000
export const MAX_BACKUP_CHECKLISTS = 1000
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/heic', 'image/heif'])
const photoExt = /\.(?:jpe?g|png|webp|gif|avif|heic|heif)$/i
const base64Syntax = /^[A-Za-z0-9+/]+={0,2}$/

interface PortablePhoto { id: string; name: string; mime: string; base64: string }
type PortableObservation = Omit<Observation, 'photos' | 'demo'> & { photos: PortablePhoto[] }

export interface BackupPreview {
  exportedAt: string
  observations: Observation[]
  checklists: Checklist[]
  photoCount: number
}

const field = (value: unknown, label: string, max: number, required = false): string => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(`Invalid ${label}.`)
  return value.trim()
}
const entry = (raw: unknown, label: string): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`Invalid ${label}.`)
  return raw as Record<string, unknown>
}

/** Only accept timestamps with an explicit zone, and reject invalid calendar values. */
export function parseTimestamp(value: unknown, label = 'observation time'): string {
  const raw = typeof value === 'string' ? value.trim() : ''
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+\-]\d{2}:\d{2})$/i)
  if (!match || !Number.isFinite(Date.parse(raw))) throw new Error(`Invalid ${label}. Use ISO date and time with Z or a UTC offset.`)
  const [, year, month, day, hour, minute, second = '0'] = match
  const local = new Date(0)
  local.setUTCFullYear(+year, +month - 1, +day); local.setUTCHours(+hour, +minute, +second, 0)
  if (+year < 1 || local.getUTCFullYear() !== +year || local.getUTCMonth() !== +month - 1 || local.getUTCDate() !== +day ||
      local.getUTCHours() !== +hour || local.getUTCMinutes() !== +minute || local.getUTCSeconds() !== +second) {
    throw new Error(`Invalid ${label}.`)
  }
  return new Date(raw).toISOString()
}
export function validateCoordinates(raw: unknown): Observation['coordinates'] {
  if (raw === undefined) return undefined
  const {lat, lng} = entry(raw, 'coordinate pair')
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Invalid coordinate pair. Latitude must be between −90 and 90 and longitude between −180 and 180.')
  }
  return { lat, lng }
}
function validateCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 999999) throw new Error('Count must be a whole number from 1 to 999,999.')
  return value
}
function validatePhotoMetadata(id: unknown, name: unknown, mime: unknown): Pick<PortablePhoto, 'id'|'name'|'mime'> {
  const safeId = field(id, 'photo ID', 128, true)
  const safeName = field(name, 'photo name', 255, true)
  const safeMime = field(mime, 'photo media type', 48).toLowerCase()
  if (!imageTypes.has(safeMime) && !(safeMime === '' && photoExt.test(safeName))) throw new Error('Unsupported photo media type.')
  return { id: safeId, name: safeName, mime: safeMime }
}
function encodeBase64(bytes: Uint8Array): string {
  // Each nonfinal chunk is a multiple of three; output has only final padding.
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 24576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))))
  return chunks.join('')
}
function decodePhoto(raw: unknown): Photo {
  const photo = entry(raw, 'photo')
  const meta = validatePhotoMetadata(photo.id, photo.name, photo.mime)
  const str = photo.base64
  if (typeof str !== 'string' || !str || str.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || str.length % 4 !== 0 || !base64Syntax.test(str)) throw new Error('Invalid or oversized photo bytes.')
  const binary = atob(str)
  if (!binary.length || binary.length > MAX_PHOTO_BYTES) throw new Error('A photo must be from 1 byte to 12 MB.')
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  return { id: meta.id, name: meta.name, blob: new Blob([bytes], {type: meta.mime}) }
}

export function validateObservationFields(raw: unknown): Omit<Observation, 'photos'> {
  const row = entry(raw, 'observation')
  const id = field(row.id, 'observation ID', 128, true)
  if (row.demo === true || id.startsWith('sample-')) throw new Error('Sample observations cannot be imported.')
  return {
    id, species: field(row.species, 'species', 160, true), observedAt: parseTimestamp(row.observedAt),
    place: field(row.place, 'place', 180), count: validateCount(row.count), notes: field(row.notes, 'field notes', 7000),
    coordinates: validateCoordinates(row.coordinates), updatedAt: parseTimestamp(row.updatedAt, 'last-edited time'),
  }
}
function decodeObservation(value: unknown): Observation {
  const row = entry(value, 'observation')
  if (!Array.isArray(row.photos) || row.photos.length > MAX_PHOTOS) throw new Error(`Invalid photo list. Limit: ${MAX_PHOTOS} per observation.`)
  const photos = row.photos.map(decodePhoto)
  if (new Set(photos.map(photo => photo.id)).size !== photos.length) throw new Error('Duplicate photo IDs in one observation.')
  return { ...validateObservationFields(row), photos }
}
function wrapRows<T>(values: unknown[], parse: (value: unknown) => T, noun: string): T[] {
  return values.map((value, i) => {
    try { return parse(value) }
    catch (cause) { throw new Error(`${noun} ${i + 1}: ${cause instanceof Error ? cause.message : 'invalid record.'}`) }
  })
}
function assertUnique<T>(rows: T[], key: (row: T) => string, label: string) {
  if (new Set(rows.map(key)).size !== rows.length) throw new Error(`Duplicate ${label} in backup.`)
}

/** Read a consistent journal/checklist snapshot and return a portable personal-only JSON file. */
export async function exportBackup(database: TrailDatabase = db): Promise<Blob> {
  const [personal, checklists] = await database.transaction('r', database.observations, database.checklists, async () => [
    (await database.observations.toArray()).filter(row => !row.demo), await database.checklists.toArray(),
  ] as const)
  if (personal.length > MAX_BACKUP_OBSERVATIONS || checklists.length > MAX_BACKUP_CHECKLISTS) throw new Error('This journal is larger than one portable backup can hold.')
  const photoBytes = personal.reduce((sum, row) => sum + row.photos.reduce((size, photo) => size + photo.blob.size, 0), 0)
  if (photoBytes * 4 / 3 > MAX_BACKUP_BYTES) throw new Error('The original photos exceed the 128 MiB backup limit.')
  const observations: PortableObservation[] = []
  for (const row of personal) {
    const photos: PortablePhoto[] = []
    if (row.photos.length > MAX_PHOTOS) throw new Error(`At most ${MAX_PHOTOS} photos are supported on one observation.`)
    for (const photo of row.photos) {
      const meta = validatePhotoMetadata(photo.id, photo.name, photo.blob.type)
      if (!photo.blob.size || photo.blob.size > MAX_PHOTO_BYTES) throw new Error('A photo must be from 1 byte to 12 MB.')
      photos.push({ ...meta, base64: encodeBase64(new Uint8Array(await photo.blob.arrayBuffer())) })
    }
    observations.push({ ...validateObservationFields(row), photos })
  }
  const blob = new Blob([JSON.stringify({
    format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), observations, checklists: checklists.map(validateChecklist),
  })], { type: 'application/json' })
  if (blob.size > MAX_BACKUP_BYTES) throw new Error('The resulting file exceeds the 128 MiB backup limit.')
  return blob
}

export async function readBackupFile(file: File): Promise<BackupPreview> {
  if (!/\.json$/i.test(file.name) || (file.type !== '' && !['application/json', 'text/json', 'text/plain', 'application/octet-stream'].includes(file.type))) throw new Error('Choose a TrailNote JSON backup file (.json).')
  if (!file.size || file.size > MAX_BACKUP_BYTES) throw new Error('Backup files must be from 1 byte to 128 MiB.')
  let parsed: unknown
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())) }
  catch { throw new Error('This file is not valid JSON.') }
  const raw = entry(parsed, 'backup file')
  if (raw.format !== BACKUP_FORMAT) throw new Error('This is not a TrailNote backup.')
  if (raw.version !== BACKUP_VERSION) throw new Error(`Unsupported TrailNote backup version. This app reads version ${BACKUP_VERSION}.`)
  const exportedAt = parseTimestamp(raw.exportedAt, 'export time')
  if (!Array.isArray(raw.observations) || raw.observations.length > MAX_BACKUP_OBSERVATIONS ||
      !Array.isArray(raw.checklists) || raw.checklists.length > MAX_BACKUP_CHECKLISTS) throw new Error('Invalid or oversized record collections.')
  const observations = wrapRows(raw.observations, decodeObservation, 'Observation')
  const checklists = wrapRows(raw.checklists, validateChecklist, 'Checklist')
  assertUnique(observations, row => row.id, 'observation IDs')
  assertUnique(checklists, list => list.id, 'checklist IDs')
  assertUnique(checklists, list => normalizeSearch(list.name), 'checklist names')
  const photoCount = observations.reduce((sum, row) => sum + row.photos.length, 0)
  return { exportedAt, observations, checklists, photoCount }
}

export interface RestoreTarget { observations: number; lists: number; revision: string }

async function readRestoreTarget(database: TrailDatabase): Promise<RestoreTarget> {
  const rows = await database.observations.filter(row => !row.demo).toArray()
  const lists = await database.checklists.toArray()
  const revision = JSON.stringify([
    rows.map(r => JSON.stringify([r.id, r.updatedAt, r.localRevision])).sort(),
    lists.map(r => JSON.stringify([r.id, r.updatedAt, r.localLineage, r.localRevision])).sort(),
  ])
  return { observations: rows.length, lists: lists.length, revision }
}
export async function inspectRestoreTarget(database: TrailDatabase = db): Promise<RestoreTarget> {
  return database.transaction('r', database.observations, database.checklists, () => readRestoreTarget(database))
}

/** Retain local samples. Replace all personal data across both stores atomically. */
export async function restoreBackup(preview: BackupPreview, database: TrailDatabase = db, expected?: RestoreTarget): Promise<void> {
  await database.transaction('rw', database.observations, database.checklists, async () => {
    if (expected && expected.revision !== (await readRestoreTarget(database)).revision) {
      throw new Error('Your journal changed after this preview opened. Cancel and reopen the backup to review the updated data.')
    }
    await database.observations.filter(row => !row.demo).delete()
    await database.observations.bulkAdd(preview.observations)
    await replaceAllChecklists(preview.checklists, database)
  })
}
