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
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function buildObservation(input: ObservationDraft, old?: Observation): Observation {
  if (!input.species.trim()) throw new Error('Enter a species or a descriptive name.')
  if (!Number.isFinite(Date.parse(input.observedAt))) throw new Error('Enter a valid date and time.')
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > 999999) throw new Error('Count must be a whole number from 1 to 999,999.')
  const c = input.coordinates
  if (c && (!Number.isFinite(c.lat) || !Number.isFinite(c.lng) || Math.abs(c.lat) > 90 || Math.abs(c.lng) > 180)) {
    throw new Error('Latitude must be between −90 and 90, and longitude between −180 and 180.')
  }
  if (input.photos.length > MAX_PHOTOS) throw new Error(`Add at most ${MAX_PHOTOS} photos per observation.`)
  return {
    ...input, id: old?.id ?? crypto.randomUUID(), species: input.species.trim(),
    observedAt: new Date(input.observedAt).toISOString(), place: input.place.trim(),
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

export function selectObservations(rows: Observation[], search = '', order: SortOrder = 'newest'): Observation[] {
  const terms = normalizeSearch(search).split(/\s+/).filter(Boolean)
  return rows.filter((row) => {
    const haystack = normalizeSearch([row.species, row.place, row.notes].join(' '))
    return terms.every((term) => haystack.includes(term))
  }).sort((a, b) => {
    if (order === 'species') return a.species.localeCompare(b.species) || b.observedAt.localeCompare(a.observedAt)
    return order === 'oldest' ? a.observedAt.localeCompare(b.observedAt) : b.observedAt.localeCompare(a.observedAt)
  })
}

export function totals(rows: readonly Observation[], speciesKey = normalizeSearch) {
  return {
    observations: rows.length,
    species: new Set(rows.map(row => speciesKey(row.species))).size,
    places: new Set(rows.flatMap(row => row.place ? [normalizeSearch(row.place).replace(/\s+/gu, ' ')] : [])).size,
  }
}
