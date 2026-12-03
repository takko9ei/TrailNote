import 'fake-indexeddb/auto'
import { describe, it, expect, vi } from 'vitest'
import { TrailDatabase, deleteObservation, loadJournal, ObservationConflict, removeExamples, saveObservation, seedExamples } from '../src/db'
import { exportBackup, inspectRestoreTarget, readBackupFile, restoreBackup } from '../src/backup'
import { buildObservation } from '../src/model'

describe('the IndexedDB journal', () => {
  const initial = () => buildObservation({
    species: 'Common Kingfisher', observedAt: '2026-12-03T10:00', place: 'Path', count: 1, notes: '',
    photos: [{ id: 'photo', name: 'bird.png', blob: new Blob(['original bytes'], { type: 'image/png' }) }],
  })

  it('allows one simultaneous edit and rejects stale deletion, with a strictly newer timestamp in the same millisecond', async () => {
    const first = new TrailDatabase(`test-${crypto.randomUUID()}`)
    const second = new TrailDatabase(first.name)
    try {
      const original = await saveObservation(initial(), undefined, first)
      const [copy] = await loadJournal(second)
      const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(original.updatedAt))
      try {
        const results = await Promise.allSettled([
          saveObservation({ ...original, notes: 'first' }, original, first),
          saveObservation({ ...copy, notes: 'second' }, copy, second),
        ])
        expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
        expect(results.filter(result => result.status === 'rejected')[0]).toMatchObject({ reason: expect.any(ObservationConflict) })
        const [latest] = await loadJournal(first)
        expect(Date.parse(latest.updatedAt)).toBe(Date.parse(original.updatedAt) + 1)
        await expect(deleteObservation(copy, second)).rejects.toBeInstanceOf(ObservationConflict)
        expect(await latest.photos[0].blob.text()).toBe('original bytes')
        await deleteObservation(latest, first)
        await expect(saveObservation({ ...copy, notes: 'do not resurrect' }, copy, second)).rejects.toBeInstanceOf(ObservationConflict)
        expect(await loadJournal(second)).toEqual([])
      } finally { now.mockRestore() }
    } finally { second.close(); await first.delete() }
  })

  it('detects a real backup restore with the same id and timestamp without exporting the local revision', async () => {
    const database = new TrailDatabase(`test-${crypto.randomUUID()}`)
    try {
      const original = await saveObservation(initial(), undefined, database)
      const blob = await exportBackup(database)
      expect(JSON.parse(await blob.text()).observations[0]).not.toHaveProperty('localRevision')
      const preview = await readBackupFile(new File([blob], 'backup.json', { type: 'application/json' }))
      const initialTarget = await inspectRestoreTarget(database)
      await restoreBackup(preview, database)
      await expect(restoreBackup(preview, database, initialTarget)).rejects.toThrow('Your journal changed')
      const [restored] = await loadJournal(database)
      expect(restored.id).toBe(original.id)
      expect(restored.updatedAt).toBe(original.updatedAt)
      expect(restored.localRevision).not.toBe(original.localRevision)
      await expect(saveObservation({ ...original, notes: 'stale' }, original, database)).rejects.toBeInstanceOf(ObservationConflict)
      await expect(deleteObservation(original, database)).rejects.toBeInstanceOf(ObservationConflict)
      expect(await restored.photos[0].blob.text()).toBe('original bytes')
    } finally { await database.delete() }
  })

  it('rejects a malformed revision and propagates a write abort without changing the observation', async () => {
    const database = new TrailDatabase(`test-${crypto.randomUUID()}`)
    try {
      const original = await saveObservation(initial(), undefined, database)
      const malformed = { ...original, updatedAt: '' }
      await expect(saveObservation(malformed, malformed, database)).rejects.toBeInstanceOf(ObservationConflict)
      const abort = () => { throw new DOMException('Simulated quota error', 'QuotaExceededError') }
      database.observations.hook('updating', abort)
      await expect(saveObservation({ ...original, notes: 'never committed' }, original, database)).rejects.toMatchObject({ name: 'QuotaExceededError' })
      database.observations.hook('updating').unsubscribe(abort)
      const [current] = await loadJournal(database)
      expect(current.notes).toBe(original.notes)
      expect(current.updatedAt).toBe(original.updatedAt)
      expect(current.localRevision).toBe(original.localRevision)
      expect(await current.photos[0].blob.text()).toBe('original bytes')
    } finally { await database.delete() }
  })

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
