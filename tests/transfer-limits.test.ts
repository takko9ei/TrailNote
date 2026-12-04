import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { BackupLimitError, exportBackup, inspectBackupSize, MAX_BACKUP_BYTES, MAX_BACKUP_OBSERVATIONS } from '../src/backup'
import { exportCsv, MAX_CSV_ROWS } from '../src/csv'
import { TrailDatabase } from '../src/db'

describe('export limits', () => {
  it('refuses both over-row exports without losing or redirecting the journal', async () => {
    const db = new TrailDatabase(`transfer-limit-test-${crypto.randomUUID()}`)
    const count = Math.max(MAX_BACKUP_OBSERVATIONS, MAX_CSV_ROWS) + 1
    const time = '2026-01-01T00:00:00.000Z'
    const fixture = { id: 'row-0', species: 'Synthetic Bird', observedAt: time, updatedAt: time, count: 1, place: '', notes: '', photos: [] }
    try {
      await db.observations.bulkAdd(Array.from({ length: count }, (_, i) => ({ ...fixture, id: 'row-' + i })))
      const size = await inspectBackupSize(db)
      expect(size.observationCount).toBe(count)
      expect(size.encodedBytes).toBeLessThan(MAX_BACKUP_BYTES)
      expect(size.fits).toBe(false)
      const json = await exportBackup(db).catch((error: unknown) => error)
      const csv = await exportCsv(false, db).catch((error: unknown) => error)
      expect(json).toBeInstanceOf(BackupLimitError)
      expect(csv).toBeInstanceOf(Error)
      for (const error of [json, csv]) {
        expect(String(error)).toMatch(/Neither a full JSON backup nor a CSV of the whole journal is available/)
        expect(String(error)).toMatch(/No records changed/)
      }
      expect(await db.observations.count()).toBe(count)
      expect(await db.observations.get(fixture.id)).toMatchObject(fixture)
    } finally { await db.delete() }
  }, 15_000)
})
