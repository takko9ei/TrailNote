import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { appendCsv, createCsv, MAX_CSV_BYTES, previewCsv, readCsvFile } from '../src/csv'
import { TrailDatabase, seedExamples } from '../src/db'
import { buildObservation } from '../src/model'

const stores: TrailDatabase[] = []
const createDb = () => {
  const db = new TrailDatabase(`csv-test-${crypto.randomUUID()}`)
  stores.push(db); return db
}
afterEach(async () => { for (const db of stores.splice(0)) await db.delete() })
const timestamp = '2026-12-03T10:15:00+09:00'
const fixture = buildObservation({
  species: '普通翠鸟', observedAt: timestamp, place: '河边, "West"', count: 4,
  notes: '雨\r\n=field mark', photos: [], coordinates:{lat:0,lng:-139.69},
})

describe('TrailNote CSV', () => {
  it('round-trips UTF-8/BOM, CRLF, Japanese/Chinese, commas, escape quotes and multiline text', () => {
    const data = createCsv([fixture], true)
    expect(data.charCodeAt(0)).toBe(0xFEFF)
    const preview = previewCsv(data)
    expect(preview.issues).toEqual([])
    expect(preview.candidates[0].observation).toMatchObject({
      species: fixture.species, observedAt: fixture.observedAt, place: fixture.place,
      count: fixture.count, notes: fixture.notes, coordinates: fixture.coordinates, photos: [],
    })
  })

  it('omits coordinates by default and neutralizes dangerous text prefixes without losing original text', () => {
    const record = { ...fixture, species:'=SUM(1,2)', place:"'Harbour", notes:'＠risk' }
    const data = createCsv([record])
    expect(data).toContain(`"'=SUM(1,2)"`)
    expect(data).toContain(",''Harbour,,,")
    expect(data).toContain(",'＠risk")
    expect(data).not.toContain('-139.69')
    const imported = previewCsv(data).candidates[0].observation
    expect(imported).toMatchObject({species:record.species, place:record.place, notes:record.notes})
    expect(imported.coordinates).toBeUndefined()
  })

  it('shows line-specific mixed-row errors, plus duplicates against stored and same-file rows', () => {
    const raw = [
      'species,observed_at,count,place,latitude,longitude,notes',
      `カワセミ,${timestamp},2,塘,0,0,"one\n two"`,
      `Grey Heron,${timestamp},bad,Park,,,bad count`,
      `Japanese Tit,${timestamp},1,Yard,0,,one missing coordinate`,
      `カワセミ,${timestamp},2,塘,0,0,"one\n two"`,
      `Sample,${timestamp},3,Park,,,valid`,
    ].join('\n')
    const check = previewCsv(raw)
    expect(check.candidates.map(row => row.line)).toEqual([2,8])
    expect(check.issues.map(row => row.line)).toEqual([4,5])
    expect(check.duplicates).toBe(1)
    expect(previewCsv(raw, [check.candidates[0].observation]).duplicates).toBe(2)
  })

  it('appends once, rechecks duplicates in the write transaction, and never updates existing observations', async () => {
    const db = createDb()
    await db.observations.add(fixture)
    await seedExamples(db)
    const candidate = { ...fixture, id:'new-input', species:'Japanese Tit' }
    const data = createCsv([fixture, candidate])
    const preview = await readCsvFile(new File([data], 'journal.csv', { type:'text/csv' }), db)
    expect(preview.duplicates).toBe(1)
    expect(await appendCsv(preview, db)).toEqual({ added:1, skipped:0 })
    expect(await appendCsv(preview, db)).toEqual({ added:0, skipped:1 })
    expect((await db.observations.toArray()).filter(row => !row.demo).map(row => row.species).sort()).toEqual(['Japanese Tit', '普通翠鸟'])
    expect((await db.observations.get(fixture.id))?.coordinates).toEqual(fixture.coordinates)
  })

  it('retains distinct explicit points and prefers them to an otherwise matching blank row, in either order', () => {
    const blank = { ...fixture, coordinates: undefined }
    const second = { ...fixture, coordinates: { lat: 0, lng: -139.7 } }
    for (const observations of [[blank, fixture, second, fixture], [fixture, second, blank, fixture]]) {
      const preview = previewCsv(createCsv(observations, true))
      expect(preview.issues).toEqual([])
      expect(preview.duplicates).toBe(2)
      expect(preview.candidates.map(({ observation }) => observation.coordinates)).toEqual([fixture.coordinates, second.coordinates])
    }
    expect(previewCsv(createCsv([fixture]), [second]).duplicates).toBe(1)
    expect(previewCsv(createCsv([fixture], true), [blank]).candidates).toHaveLength(1)
  })

  it('does not suppress a different precise point even if a matching point is written after preview', async () => {
    const db = createDb()
    const other = { ...fixture, coordinates: { lat: 0.125, lng: -139.69 } }
    const preview = previewCsv(createCsv([fixture, other], true))
    expect(preview.candidates).toHaveLength(2)
    await db.observations.add(fixture)
    expect(await appendCsv(preview, db)).toEqual({ added: 1, skipped: 1 })
    expect(await appendCsv(preview, db)).toEqual({ added: 0, skipped: 2 })
    const kept = await db.observations.toArray()
    expect(kept).toHaveLength(2)
    expect(kept.map(row => row.coordinates)).toEqual(expect.arrayContaining([fixture.coordinates, other.coordinates]))
    expect(await db.observations.get(fixture.id)).toEqual(fixture)
  })

  it('rejects invalid UTF-8, CSV structure, suspicious file type and oversize inputs', async () => {
    const db = createDb()
    expect(() => previewCsv('species,observed_at\n"unfinished')).toThrow(/Unclosed/)
    expect(() => previewCsv('species,notes\nKingfisher,note')).toThrow(/header/)
    await expect(readCsvFile(new File(['species'], 'wrong.csv', { type:'image/svg+xml' }), db)).rejects.toThrow(/CSV file/)
    const big = new File(['species'], 'big.csv'); Object.defineProperty(big, 'size', {value:MAX_CSV_BYTES + 1})
    await expect(readCsvFile(big, db)).rejects.toThrow(/8 MiB/)
    await expect(readCsvFile(new File([new Uint8Array([0xff, 0x80])], 'invalid.csv'), db)).rejects.toThrow(/UTF-8/)
  })
})
