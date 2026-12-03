import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { exportBackup, readBackupFile, restoreBackup } from '../src/backup'
import { TrailDatabase } from '../src/db'

it('exports and reimports v1 observations normalized outside the four-digit civil-year range', async () => {
  const database = new TrailDatabase(`backup-boundary-${crypto.randomUUID()}`)
  const expected = ['0000-12-31T15:00:00.000Z', '+010000-01-01T04:59:00.000Z']
  const originals = ['0001-01-01T00:00:00+09:00', '9999-12-31T23:59:00-05:00']
  const raw = {
    format: 'trailnote-backup', version: 1, exportedAt: '2026-12-03T12:00:00Z', checklists: [],
    observations: originals.map((observedAt, index) => ({
      id: String(index), species: 'Synthetic bird', count: 1, place: '', notes: '', observedAt,
      updatedAt: '2026-12-03T12:00:00Z', photos: [],
    })),
  }
  const file = (blob: Blob) => new File([blob], 'boundary.json', { type: 'application/json' })
  try {
    const preview = await readBackupFile(file(new Blob([JSON.stringify(raw)])))
    expect(preview.observations.map(row => row.observedAt)).toEqual(expected)
    await restoreBackup(preview, database)
    const restored = await readBackupFile(file(await exportBackup(database)))
    expect(restored.observations.map(row => row.observedAt)).toEqual(expected)
  } finally { await database.delete() }
})
