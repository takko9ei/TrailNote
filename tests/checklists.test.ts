import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addChecklistSpecies, archiveChecklist, ChecklistDatabase, createChecklist, deleteChecklist,
  journalSpeciesKeys, loadChecklists, removeChecklistSpecies, renameChecklist, replaceAllChecklists,
  setChecklistCompletion, validateChecklist,
} from '../src/checklists'
import { buildObservation, type Observation } from '../src/model'
import { TrailDatabase } from '../src/db'
import { readBackupFile, restoreBackup } from '../src/backup'

const databases: ChecklistDatabase[] = []
function database(name = `checklists-test-${crypto.randomUUID()}`) {
  const db = new ChecklistDatabase(name); databases.push(db); return db
}
afterEach(async () => { for (const db of databases.splice(0)) await db.delete() })

describe('checklist persistence', () => {
  it('keeps a checklist, canonical species, custom names and checkmarks after reopening', async () => {
    const db = database()
    const { id } = await createChecklist('  Winter walk  ', db)
    const first = await addChecklistSpecies(id, 'カワセミ', db)
    await addChecklistSpecies(id, 'Unknown rust-colored bird', db)
    await setChecklistCompletion(id, first.items[0].id, true, db)
    db.close()
    const fresh = database(db.name)
    const existing = databases.indexOf(db)
    databases.splice(existing, 1)
    const [list] = await loadChecklists(fresh)
    expect(list).toMatchObject({ id, name: 'Winter walk', archived: false })
    expect(list.items).toMatchObject([{ species: 'Common Kingfisher', completed: true }, { species: 'Unknown rust-colored bird', completed: false }])
    await removeChecklistSpecies(id, list.items[1].id, fresh)
    expect((await loadChecklists(fresh))[0].items).toHaveLength(1)
  })

  it('detects aliases and duplicate names without mutating the earlier record', async () => {
    const db = database()
    const { id } = await createChecklist('Élan', db)
    await expect(createChecklist('elan', db)).rejects.toThrow(/already uses/)
    await createChecklist('Forest', db)
    await expect(renameChecklist(id, 'forest', db)).rejects.toThrow(/already uses/)
    await addChecklistSpecies(id, 'Alcedo atthis', db)
    await expect(addChecklistSpecies(id, '普通翠鸟', db)).rejects.toThrow(/already on/)
    expect((await db.checklists.get(id))?.items).toHaveLength(1)
  })

  it('archives without loss, restores editing, and deletes only the chosen list', async () => {
    const db = database()
    const first = await createChecklist('A', db)
    const second = await createChecklist('B', db)
    await addChecklistSpecies(first.id, 'Japanese Tit', db)
    await archiveChecklist(first.id, true, db)
    await expect(addChecklistSpecies(first.id, 'Kingfisher', db)).rejects.toThrow(/Restore/)
    expect((await db.checklists.get(first.id))?.items).toHaveLength(1)
    await archiveChecklist(first.id, false, db)
    expect((await renameChecklist(first.id, 'New A', db)).name).toBe('New A')
    await deleteChecklist(first.id, db)
    expect((await loadChecklists(db)).map(row => row.id)).toEqual([second.id])
  })

  it('retains both rapid updates on the same list', async () => {
    const db = database()
    const { id } = await createChecklist('Both sightings', db)
    await Promise.all([addChecklistSpecies(id, 'Japanese Tit', db), addChecklistSpecies(id, 'Grey Heron', db)])
    expect((await loadChecklists(db))[0].items.map(x => x.species).sort()).toEqual(['Grey Heron', 'Japanese Tit'])
  })
})

describe('checklist backup and journal context', () => {
  it('restores and edits a v1 backup with legacy labels that are now multilingual aliases', async () => {
    const db = database()
    const date = '2026-12-03T09:00:00.000Z'
    const items = [
      { id: 'english', species: 'Japanese Bush Warbler', completed: true },
      { id: 'japanese', species: 'ウグイス', completed: false },
    ]
    const legacy = { id: 'legacy', name: 'Before catalog expansion', items, archived: false, createdAt: date, updatedAt: date }
    const text = JSON.stringify({ format: 'trailnote-backup', version: 1, exportedAt: date, observations: [], checklists: [legacy] })
    const backup = await readBackupFile(new File([text], 'legacy.json', { type: 'application/json' }))
    await restoreBackup(backup, db)
    expect(await loadChecklists(db)).toEqual([legacy])
    await setChecklistCompletion('legacy', 'english', false, db)
    await setChecklistCompletion('legacy', 'japanese', true, db)
    expect((await db.checklists.get('legacy'))?.items).toEqual([
      { id: 'english', species: 'Japanese Bush Warbler', completed: false },
      { id: 'japanese', species: 'ウグイス', completed: true },
    ])
    await expect(addChecklistSpecies('legacy', 'Horornis diphone', db)).rejects.toThrow(/already on/)
    expect(() => validateChecklist({ ...legacy, items: [...items, { id: 'duplicate', species: 'japanese BUSH warbler', completed: false }] })).toThrow(/duplicate/)
  })

  it('restores complete checklist records, while rejecting malformed or duplicate backups before clearing', async () => {
    const source = database()
    const { id } = await createChecklist('Winter', source)
    const withSpecies = await addChecklistSpecies(id, 'Japanese Tit', source)
    await setChecklistCompletion(id, withSpecies.items[0].id, true, source)
    await archiveChecklist(id, true, source)
    const backup = JSON.parse(JSON.stringify(await loadChecklists(source)))
    const target = database()
    const old = await createChecklist('Old data', target)
    await expect(replaceAllChecklists([backup[0], { name: 'not a full record' }], target)).rejects.toThrow()
    await expect(replaceAllChecklists([backup[0], backup[0]], target)).rejects.toThrow(/duplicate/)
    expect((await loadChecklists(target))[0].id).toBe(old.id)
    await replaceAllChecklists(backup, target)
    expect(await loadChecklists(target)).toEqual(backup)
    expect(validateChecklist(backup[0]).archived).toBe(true)
  })

  it('marks journal context from personal records only, separate from manual completion', async () => {
    const species = (name: string) => buildObservation({ species: name, observedAt: '2026-12-03T10:10', place: 'Test', count: 1, notes: '', photos: [] })
    expect(journalSpeciesKeys([species('カワセミ'), { ...species('Japanese Tit'), demo: true }])).toEqual(new Set(['common kingfisher']))
    const db = database()
    const { id } = await createChecklist('Day walk', db)
    const next = await addChecklistSpecies(id, 'Common Kingfisher', db)
    expect(next.items[0].completed).toBe(false)
  })
})

describe('unified journal and checklist storage', () => {
  it('opens the deployed v1 journal as v2 without altering observation identity or photo bytes', async () => {
    const name = `trailnote-v1-upgrade-${crypto.randomUUID()}`
    const legacy = new Dexie(name)
    legacy.version(1).stores({ observations: 'id,observedAt,species,demo' })
    const photo = { id: 'photo-test', name: 'test.png', blob: new Blob([new Uint8Array([0, 29, 255, 80])], { type: 'image/png' }) }
    const row = buildObservation({ species: 'Japanese Tit', observedAt: '2026-12-03T10:10', place: 'Test', count: 2, notes: 'Original note', photos: [photo] })
    try { await legacy.table<Observation, string>('observations').add(row) } finally { legacy.close() }

    const upgraded = database(name)
    expect(upgraded).toBeInstanceOf(TrailDatabase)
    await createChecklist('After migration', upgraded)
    expect(upgraded.verno).toBe(2)
    const stored = await upgraded.observations.get(row.id)
    expect(stored).toMatchObject({ id: row.id, species: row.species, notes: 'Original note', count: 2, photos: [{ id: photo.id, name: photo.name, blob: { type: 'image/png' } }] })
    expect([...new Uint8Array(await stored!.photos[0].blob.arrayBuffer())]).toEqual([0, 29, 255, 80])
  })

  it('rolls back both stores when a combined replace transaction fails after writing', async () => {
    const db = database()
    const row = buildObservation({ species: 'Grey Heron', observedAt: '2026-12-03T10:10', place: 'Original', count: 1, notes: '', photos: [] })
    await db.observations.add(row)
    const old = await createChecklist('Original checklist', db)
    const replacement = { ...old, id: crypto.randomUUID(), name: 'Replacement checklist' }
    await expect(db.transaction('rw', db.observations, db.checklists, async () => {
      await db.observations.clear()
      await db.observations.add({ ...row, place: 'Replacement' })
      await replaceAllChecklists([replacement], db)
      expect((await loadChecklists(db)).map(list => list.id)).toEqual([replacement.id])
      throw new Error('Injected rollback')
    })).rejects.toThrow('Injected rollback')
    expect((await db.observations.get(row.id))?.place).toBe('Original')
    expect(await loadChecklists(db)).toEqual([old])
  })
})
