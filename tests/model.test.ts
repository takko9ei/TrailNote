import { describe, expect, it } from 'vitest'
import { buildObservation, localDateTimeValue, normalizeSearch, preparePhotos, selectObservations, totals } from '../src/model'
import { findTaxa } from '../src/species'

const draft = { species: '  Élan ', observedAt: '2026-12-03T10:15', place: ' Oak Grove ', count: 2, notes: ' Quiet ', photos: [] }

describe('observations', () => {
  it('trims labels and keeps a stable identity through edits', () => {
    const row = buildObservation(draft)
    expect(row.species).toBe('Élan')
    expect(row.place).toBe('Oak Grove')
    expect(row.notes).toBe('Quiet')
    expect(localDateTimeValue(new Date(row.observedAt))).toBe(draft.observedAt)
    expect(buildObservation({ ...draft, count: 3 }, row)).toMatchObject({ id: row.id, count: 3 })
  })
  it('rejects invalid dates, coordinates, counts and blank names', () => {
    expect(() => buildObservation({ ...draft, species: ' ' })).toThrow(/species/)
    expect(() => buildObservation({ ...draft, observedAt: 'bad' })).toThrow(/date/)
    expect(() => buildObservation({ ...draft, coordinates: { lat: 91, lng: 0 } })).toThrow(/latitude/i)
    expect(() => buildObservation({ ...draft, count: 0 })).toThrow(/count/i)
    expect(() => buildObservation({ ...draft, count: 1.5 })).toThrow(/count/i)
  })
  it('accepts only bounded image attachments and preserves the original blob', () => {
    const file = new File(['image bytes'], 'trail.png', { type: 'image/png' })
    expect(preparePhotos([file], 0)[0].blob).toBe(file)
    expect(() => preparePhotos([new File(['a'], 'script.svg', { type: 'image/svg+xml' })], 0)).toThrow(/supported/)
    expect(() => preparePhotos([file], 6)).toThrow(/at most/)
    expect(() => preparePhotos([new File([], 'empty.png', { type: 'image/png' })], 0)).toThrow(/12 MB/)
  })
  it('filters accent-insensitively across fields and counts distinct species and places', () => {
    const first = buildObservation(draft)
    const second = buildObservation({ ...draft, species: 'elan', observedAt: '2026-12-05T09:00', place: 'Oak Grove' })
    const third = buildObservation({ ...draft, species: 'Kingfisher', place: 'River', observedAt: '2026-12-04T09:00' })
    const input = [first, second, third]
    expect(selectObservations(input, 'elan oak', 'oldest').map(r => r.id)).toEqual([first.id, second.id])
    expect(selectObservations(input).map(r => r.id)).toEqual([second.id, third.id, first.id])
    expect(totals(input)).toEqual({ observations: 3, species: 2, places: 2 })
  })
})

describe('species', () => {
  it('recognises English, Japanese, Chinese and scientific names', () => {
    for (const name of ['Common Kingfisher', 'カワセミ', '普通翠鸟', 'Alcedo atthis']) {
      expect(findTaxa(name)[0]?.common).toBe('Common Kingfisher')
    }
    expect(findTaxa('unlisted taxon')).toEqual([])
    expect(normalizeSearch('ハ')).not.toBe(normalizeSearch('バ'))
    expect(normalizeSearch('ハ\u3099')).toBe(normalizeSearch('バ'))
  })
})
