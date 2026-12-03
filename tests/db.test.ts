import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import { TrailDatabase, loadJournal, removeExamples, seedExamples } from '../src/db'
import { buildObservation } from '../src/model'

describe('the IndexedDB journal', () => {
  it('preserves observation photos across database connections', async () => {
    const name = `test-${crypto.randomUUID()}`
    const first = new TrailDatabase(name)
    const row = buildObservation({
      species: 'Japanese Tit', observedAt: '2026-12-03T10:00', place: 'Path', count: 1, notes: '',
      photos: [{ id: 'photo', name: 'tit.png', blob: new Blob(['a photo'], { type: 'image/png' }) }],
    })
    await first.observations.put(row)
    first.close()
    const second = new TrailDatabase(name)
    try {
      const [stored] = await loadJournal(second)
      expect(stored.id).toBe(row.id)
      expect(stored.photos[0].blob.type).toBe('image/png')
      expect(await stored.photos[0].blob.text()).toBe('a photo')
      await second.observations.delete(row.id)
      expect(await loadJournal(second)).toEqual([])
    } finally { await second.delete() }
  })

  it('only inserts examples on request and never deletes personal records with them', async () => {
    const testDb = new TrailDatabase(`test-${crypto.randomUUID()}`)
    const personal = buildObservation({ species: 'Common Kingfisher', observedAt: '2026-12-03T10:00', place: 'Path', count: 1, notes: '', photos: [] })
    try {
      expect(await loadJournal(testDb)).toEqual([])
      await testDb.observations.add(personal)
      await seedExamples(testDb)
      await seedExamples(testDb)
      expect((await loadJournal(testDb)).filter(row => row.demo)).toHaveLength(3)
      await removeExamples(testDb)
      expect((await loadJournal(testDb)).map(row => row.id)).toEqual([personal.id])
    } finally { await testDb.delete() }
  })
})
