import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { exportBackup, inspectRestoreTarget, readBackupFile, restoreBackup } from '../src/backup'
import { ChecklistConflict, addChecklistSpecies, deleteChecklist, renameChecklist, type Checklist } from '../src/checklists'
import { TrailDatabase } from '../src/db'

it('guards a pre-marker v2 checklist and gives its same-timestamp replacement a fresh local identity', async () => {
  const name = `legacy-checklist-${crypto.randomUUID()}`
  const old = new Dexie(name)
  old.version(2).stores({ observations: 'id,observedAt,species,demo', checklists: 'id,updatedAt' })
  const timestamp = '2025-01-01T00:00:00.000Z'
  const legacy: Checklist = {
    id: 'legacy-list', name: 'Legacy outing', createdAt: timestamp, updatedAt: timestamp, archived: false, items: [],
  }
  const db = new TrailDatabase(name)
  try {
    await old.table('checklists').add(legacy)
    old.close()
    const untouched = (await db.checklists.get(legacy.id))!
    expect(untouched).toEqual(legacy)

    await Promise.all([
      addChecklistSpecies(legacy.id, 'Grey Heron', db, untouched),
      addChecklistSpecies(legacy.id, 'Japanese Tit', db, untouched),
    ])
    const current = (await db.checklists.get(legacy.id))!
    expect(current.items.map(item => item.species).sort()).toEqual(['Grey Heron', 'Japanese Tit'])
    await expect(renameChecklist(legacy.id, 'Stale draft', db, untouched)).rejects.toBeInstanceOf(ChecklistConflict)
    await expect(deleteChecklist(legacy.id, db, untouched)).rejects.toBeInstanceOf(ChecklistConflict)

    const exported = JSON.parse(await (await exportBackup(db)).text())
    expect(exported.checklists[0]).not.toHaveProperty('localRevision')
    expect(exported.checklists[0]).not.toHaveProperty('localLineage')
    const stagedTarget = await inspectRestoreTarget(db)
    exported.checklists[0].items[0].completed = true
    const preview = await readBackupFile(new File([JSON.stringify(exported)], 'legacy.json', { type: 'application/json' }))
    await restoreBackup(preview, db, stagedTarget)

    const replacement = (await db.checklists.get(legacy.id))!
    expect(replacement.createdAt).toBe(current.createdAt)
    expect(replacement.updatedAt).toBe(current.updatedAt)
    expect(replacement.localRevision).not.toBe(current.localRevision)
    expect(replacement.localLineage).toBeTruthy()
    expect(replacement.localLineage).not.toBe(current.localLineage)
    await expect(addChecklistSpecies(legacy.id, 'Common Kingfisher', db, current)).rejects.toBeInstanceOf(ChecklistConflict)
    await expect(deleteChecklist(legacy.id, db, current)).rejects.toBeInstanceOf(ChecklistConflict)
    await expect(restoreBackup(preview, db, stagedTarget)).rejects.toThrow(/journal changed after this preview/)
    expect(await db.checklists.get(legacy.id)).toEqual(replacement)
  } finally {
    old.close()
    await db.delete()
  }
})
