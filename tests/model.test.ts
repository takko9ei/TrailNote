import { describe, expect, it } from 'vitest'
import { buildObservation, createObservationSelector, localDateTimeValue, normalizeSearch, preparePhotos, selectObservations, totals } from '../src/model'
import { findTaxa, journalSpeciesSearchText } from '../src/species'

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

  it('lazily folds multilingual text once per journal snapshot, and uses new text after an edit', () => {
    let reads = 0
    const original = buildObservation(draft)
    const tracked = { ...original, get notes() { reads++; return 'Caméra 青蘆湿原' } }
    const select = createObservationSelector([tracked])
    expect(select('   ')[0]).toBe(tracked)
    expect(reads).toBe(0)
    expect(select('camera')[0]).toBe(tracked)
    expect(select('青蘆湿原 camera')[0]).toBe(tracked)
    expect(select('')[0]).toBe(tracked)
    expect(reads).toBe(1)
    const edited = { ...original, notes: 'Façade revised' }
    const next = createObservationSelector([edited])
    expect(next('camera')).toEqual([])
    expect(next('facade')).toEqual([edited])
  })

  it('matches Japanese records by English, Chinese and scientific names or catalog aliases', () => {
    const kingfisher = buildObservation({ ...draft, species: 'カワセミ' })
    const merganser = buildObservation({ ...draft, species: 'カワアイサ' })
    const select = createObservationSelector([kingfisher, merganser], journalSpeciesSearchText)
    for (const query of ['kingfisher', '普通翠鸟', 'alcedo atthis']) {
      expect(select(query)).toEqual([kingfisher])
    }
    expect(select('goosander')).toEqual([merganser])
    expect(select('goosander oak quiet')).toEqual([merganser])
    expect(select('goosander oak noisy')).toEqual([])
  })

  it('resolves recorded aliases and folded primary names while keeping their original spellings', () => {
    const alias = buildObservation({ ...draft, species: 'Ｇｏｏｓａｎｄｅｒ' })
    const hiragana = buildObservation({ ...draft, species: 'かわあいさ' })
    const select = createObservationSelector([alias, hiragana], journalSpeciesSearchText)
    expect(select('common merganser')).toEqual([alias, hiragana])
    expect(select('かわあいさ')).toEqual([hiragana])
    expect(alias.species).toBe('Ｇｏｏｓａｎｄｅｒ')
    expect(hiragana.species).toBe('かわあいさ')
  })

  it('keeps free-text search for unlisted names, including partial catalog matches', () => {
    const custom = buildObservation({ ...draft, species: 'Élan Goosander' })
    const select = createObservationSelector([custom], journalSpeciesSearchText)
    expect(select('elan goosander grove')).toEqual([custom])
    expect(select('common merganser')).toEqual([])
  })

  it('still matches notes and aliases beyond the in-memory text budget', () => {
    const original = buildObservation(draft)
    const long = '観察'.repeat(3490)
    const rows = Array.from({ length: 2000 }, (_, i) => ({ ...original, id: `row-${i}`, notes: long }))
    const last = { ...original, id: 'last', species: 'カワアイサ', notes: long + ' 最後 façade' }
    const select = createObservationSelector([...rows, last], journalSpeciesSearchText)
    expect(select('facade').map(row => row.id)).toEqual(['last'])
    expect(select('最後').map(row => row.id)).toEqual(['last'])
    expect(select('goosander').map(row => row.id)).toEqual(['last'])
  })

  it('orders expanded UTC years correctly for dates and species ties', () => {
    const original = buildObservation(draft)
    const rows = [
      { ...original, id: 'modern' },
      { ...original, id: 'upper', observedAt: '+010000-01-01T00:45:06.789Z' },
      { ...original, id: 'lower', observedAt: '0000-12-31T23:15:12.345Z' },
    ]
    const select = createObservationSelector(rows)
    expect(select('', 'newest').map(row => row.id)).toEqual(['upper', 'modern', 'lower'])
    expect(select('', 'oldest').map(row => row.id)).toEqual(['lower', 'modern', 'upper'])
    expect(select('', 'species').map(row => row.id)).toEqual(['upper', 'modern', 'lower'])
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
