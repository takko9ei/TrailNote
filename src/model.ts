export interface Photo {
  id: string
  name: string
  blob: Blob
}
export interface Observation {
  id: string
  species: string
  observedAt: string
  place: string
  coordinates?: { lat: number; lng: number }
  count: number
  notes: string
  photos: Photo[]
  updatedAt: string
  demo?: boolean
}
export type ObservationDraft = Omit<Observation, 'id' | 'updatedAt' | 'demo'>
export type SortOrder = 'newest' | 'oldest' | 'species'
export const MAX_PHOTOS = 6
export const MAX_PHOTO_BYTES = 12 * 1024 * 1024
const photoMimeTypes = new Set(['image/jpeg','image/png','image/webp','image/gif','image/avif','image/heic','image/heif'])

export function localDateTimeValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function resolveObservationTime(value: string, original?: string): string {
  // The editor shows minutes. A notes-only edit must not round seconds or change
  // which occurrence of a repeated local time the original instant referred to.
  if (original && value.length === 16 && !value.startsWith('0000') && value === localDateTimeValue(new Date(original))) return original
  if (original === value && Number.isFinite(Date.parse(value))) return original
  const wall = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(value)
  if (!wall || wall[1].startsWith('0000')) throw new Error('Enter a valid date and time.')
  const [, minute, second = '00', fraction = '', zone] = wall
  const milliseconds = fraction.padEnd(3, '0')
  const full = `${minute.toUpperCase()}:${second}.${milliseconds}`
  // Validate civil calendar fields independently of this device’s time zone.
  const utc = new Date(`${full}Z`)
  if (!Number.isFinite(utc.getTime()) || utc.toISOString() !== `${full}Z`) throw new Error('Enter a valid date and time.')
  if (zone) {
    const explicit = new Date(full + zone.toUpperCase())
    if (!Number.isFinite(explicit.getTime())) throw new Error('Enter a valid date and time.')
    return explicit.toISOString()
  }
  // ECMAScript resolves a repeated time to its earlier occurrence. Reject an
  // automatic forward shift in a gap by comparing all local fields to the input.
  const local = new Date(full)
  if (localDateTimeValue(local) !== minute.toUpperCase() || local.getSeconds() !== Number(second) ||
      local.getMilliseconds() !== Number(milliseconds)) {
    throw new Error('This local time does not exist because the clocks change. Choose a different time.')
  }
  return local.toISOString()
}

export function buildObservation(input: ObservationDraft, old?: Observation): Observation {
  if (!input.species.trim()) throw new Error('Enter a species or a descriptive name.')
  const observedAt = resolveObservationTime(input.observedAt, old?.observedAt)
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > 999999) throw new Error('Count must be a whole number from 1 to 999,999.')
  const c = input.coordinates
  if (c && (!Number.isFinite(c.lat) || !Number.isFinite(c.lng) || Math.abs(c.lat) > 90 || Math.abs(c.lng) > 180)) {
    throw new Error('Latitude must be between −90 and 90, and longitude between −180 and 180.')
  }
  if (input.photos.length > MAX_PHOTOS) throw new Error(`Add at most ${MAX_PHOTOS} photos per observation.`)
  return {
    ...input, id: old?.id ?? crypto.randomUUID(), species: input.species.trim(),
    observedAt, place: input.place.trim(),
    notes: input.notes.trim(), updatedAt: new Date().toISOString(), demo: old?.demo,
  }
}

export function preparePhotos(selected: File[], existingCount: number): Photo[] {
  if (selected.length + existingCount > MAX_PHOTOS) throw new Error(`Add at most ${MAX_PHOTOS} photos per observation.`)
  return selected.map((file) => {
    const type = file.type.toLowerCase()
    if (!photoMimeTypes.has(type) && !(type === '' && /\.(?:jpe?g|png|webp|gif|avif|heic|heif)$/i.test(file.name))) {
      throw new Error(`${file.name} is not a supported image format.`)
    }
    if (!file.size || file.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} must be an image under 12 MB.`)
    return { id: crypto.randomUUID(), name: file.name, blob: file }
  })
}

export function normalizeSearch(text: string): string {
  return text.normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase().trim()
}

/** Canonical four-digit UTC strings sort lexically; expanded years do not. */
export function compareObservationTimes(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 24 && b.length === 24 && a.endsWith('Z') && b.endsWith('Z')) return a < b ? -1 : 1
  const left = Date.parse(a), right = Date.parse(b)
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right
  if (Number.isFinite(left)) return 1
  if (Number.isFinite(right)) return -1
  return a < b ? -1 : 1
}

const journalSearchBudget = 12 * 1024 * 1024 // UTF-16 code units, per immutable journal snapshot.
const journalSearchMaxEntries = 12_000

export function createObservationSelector(rows: readonly Observation[], expandSpecies: (species: string) => string = species => species) {
  const textByRow = new Map<Observation, string>()
  let remaining = journalSearchBudget
  let sorted: Observation[] | undefined
  let sortedOrder: SortOrder | undefined

  function searchText(row: Observation) {
    const cached = textByRow.get(row)
    if (cached !== undefined) return cached
    const text = normalizeSearch([expandSpecies(row.species), row.place, row.notes].join(' '))
    if (textByRow.size < journalSearchMaxEntries && text.length <= remaining) {
      textByRow.set(row, text)
      remaining -= text.length
    }
    return text
  }

  return function select(search = '', order: SortOrder = 'newest'): Observation[] {
    if (sortedOrder !== order || !sorted) {
      sorted = [...rows].sort((a, b) => {
        if (order === 'species') return a.species.localeCompare(b.species) || compareObservationTimes(b.observedAt, a.observedAt)
        return order === 'oldest' ? compareObservationTimes(a.observedAt, b.observedAt) : compareObservationTimes(b.observedAt, a.observedAt)
      })
      sortedOrder = order
    }
    const terms = normalizeSearch(search).split(/\s+/).filter(Boolean)
    if (terms.length === 0) return sorted.slice()
    // Rows beyond the memory budget are still searched, never skipped.
    return sorted.filter(row => {
      const haystack = searchText(row)
      return terms.every(term => haystack.includes(term))
    })
  }
}

export function selectObservations(rows: readonly Observation[], search = '', order: SortOrder = 'newest'): Observation[] {
  return createObservationSelector(rows)(search, order)
}

export function totals(rows: readonly Observation[], speciesKey = normalizeSearch) {
  return {
    observations: rows.length,
    species: new Set(rows.map(row => speciesKey(row.species))).size,
    places: new Set(rows.flatMap(row => row.place ? [normalizeSearch(row.place).replace(/\s+/gu, ' ')] : [])).size,
  }
}
