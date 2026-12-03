import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT, BACKUP_VERSION, exportBackup, readBackupFile, restoreBackup, inspectRestoreTarget,
  MAX_BACKUP_BYTES, parseTimestamp,
} from '../src/backup'
import { TrailDatabase, seedExamples } from '../src/db'
import { addChecklistSpecies, archiveChecklist, createChecklist, loadChecklists, setChecklistCompletion } from '../src/checklists'
import { buildObservation } from '../src/model'

const stores: TrailDatabase[] = []
const createDb = () => {
  const db = new TrailDatabase(`backup-test-${crypto.randomUUID()}`)
  stores.push(db); return db
}
afterEach(async () => { for (const db of stores.splice(0)) await db.delete() })
const file = (contents: unknown, name = 'backup.json', type = 'application/json') => new File(
  [typeof contents === 'string' ? contents : JSON.stringify(contents)], name, { type },
)
const raw = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-03T15:00:00Z', observations: [], checklists: [] }
const observation = {
  id: 'local-a', species: '  カワセミ  ', observedAt: '2026-12-03T10:15:00+09:00', updatedAt: '2026-12-03T02:00:00Z',
  place: 'River bank', count: 2, notes: 'Line one\nLine two', coordinates: { lat: 0, lng: 0 }, photos: [],
}

describe('TrailNote backup', () => {
  it('exports, reads and restores photo bytes, names, coordinates, and completed archived checklists, without samples', async () => {
    const source = createDb()
    const bytePattern = Uint8Array.from({length: 82_999}, (_, i) => i % 251)
    await source.observations.put({ ...observation, species:'カワセミ', photos: [
      { id:'image1', name:'photo.png', blob:new Blob([bytePattern], { type:'image/png' }) },
    ] })
    await seedExamples(source)
    const {id} = await createChecklist('Autumn beside the water', source)
    const checklist = await addChecklistSpecies(id, 'Japanese Tit', source)
    await setChecklistCompletion(id, checklist.items[0].id, true, source)
    await archiveChecklist(id, true, source)
    const snapshot = await exportBackup(source)
    const preview = await readBackupFile(new File([snapshot], 'TrailNote.JSON', { type: snapshot.type }))
    expect(preview.observations).toHaveLength(1)
    expect(preview.photoCount).toBe(1)
    expect(preview.checklists).toHaveLength(1)
    const target = createDb()
    await seedExamples(target)
    await target.observations.add(buildObservation({ species:'Other', observedAt:'2026-12-03T10:15:00Z', place:'Park', count:1, notes:'', photos:[] }))
    await createChecklist('Old list', target)
    await restoreBackup(preview, target)
    const records = await target.observations.toArray()
    expect(records.filter(x => !x.demo).map(x => x.id)).toEqual(['local-a'])
    expect(records.filter(x => x.demo)).toHaveLength(3)
    const restored = records.find(x => x.id === 'local-a')!
    expect(restored).toMatchObject({ coordinates: { lat: 0, lng: 0 }, notes: observation.notes, species:'カワセミ', photos:[{id:'image1', name:'photo.png', blob:{type:'image/png'}}] })
    expect(new Uint8Array(await restored.photos[0].blob.arrayBuffer())).toEqual(bytePattern)
    expect(await loadChecklists(target)).toEqual(await loadChecklists(source))
  })

  it('validates the envelope, version, extension, size, coordinate pairs, and normalized timestamp', async () => {
    await expect(readBackupFile(file(raw, 'backup.txt'))).rejects.toThrow(/JSON backup/)
    await expect(readBackupFile(file(raw, 'backup.json', 'image/png'))).rejects.toThrow(/JSON backup/)
    await expect(readBackupFile(file(''))).rejects.toThrow(/128 MiB/)
    const tooBig = file(raw); Object.defineProperty(tooBig, 'size', {value: MAX_BACKUP_BYTES + 1})
    await expect(readBackupFile(tooBig)).rejects.toThrow(/128 MiB/)
    await expect(readBackupFile(file('{'))).rejects.toThrow(/valid JSON/)
    await expect(readBackupFile(file({ ...raw, format:'other' }))).rejects.toThrow(/not a TrailNote/)
    await expect(readBackupFile(file({ ...raw, version:BACKUP_VERSION + 1 }))).rejects.toThrow(/Unsupported/)
    await expect(readBackupFile(file({ ...raw, observations:[{...observation, coordinates:{lat:4}}] }))).rejects.toThrow(/coordinate pair/)
    await expect(readBackupFile(file({ ...raw, observations:[{...observation, id:'sample-kingfisher'}] }))).rejects.toThrow(/Sample/)
    const imported = await readBackupFile(file({ ...raw, observations:[observation] }))
    expect(imported.observations[0]).toMatchObject({ species:'カワセミ', observedAt:'2026-12-03T01:15:00.000Z' })
    expect(() => parseTimestamp('2026-02-31T10:00Z')).toThrow(/Invalid/)
    expect(() => parseTimestamp('2026-12-03T10:00')).toThrow(/UTC offset/)
  })

  it('rejects duplicate IDs and malformed photo entries before showing restore', async () => {
    const db = createDb()
    const list = await createChecklist('River', db)
    await expect(readBackupFile(file({ ...raw, checklists:[list, list] }))).rejects.toThrow(/Duplicate checklist IDs/)
    await expect(readBackupFile(file({ ...raw, checklists:[list, {...list, id:'another'}] }))).rejects.toThrow(/Duplicate checklist names/)
    await expect(readBackupFile(file({ ...raw, observations:[observation, observation] }))).rejects.toThrow(/Duplicate observation IDs/)
    const photo = {id:'same-photo',name:'a.png',mime:'image/png',base64:'AQI='}
    await expect(readBackupFile(file({ ...raw, observations:[{ ...observation, photos:[photo, photo] }] }))).rejects.toThrow(/Duplicate photo IDs/)
    await expect(readBackupFile(file({ ...raw, observations:[{ ...observation, photos:[{...photo, base64:'invalid#'}] }] }))).rejects.toThrow(/photo bytes/)
    await expect(readBackupFile(file({ ...raw, observations:[{ ...observation, photos:[{...photo, mime:'image/svg+xml'}] }] }))).rejects.toThrow(/media type/)
  })

  it('preserves both stores when checklist writing fails after observations are replaced', async () => {
    const target = createDb()
    await target.observations.add({ ...observation, id:'original' })
    const existing = await createChecklist('Keep this', target)
    const preview = await readBackupFile(file({ ...raw, observations:[observation], checklists:[{ ...existing, id:'incoming-list' }] }))
    let hookTriggered = false
    const rejectChecklist = () => { hookTriggered = true; throw Error('Injected checklist write error') }
    target.checklists.hook('creating', rejectChecklist)
    await expect(restoreBackup(preview, target)).rejects.toThrow(/Injected checklist write error/)
    target.checklists.hook('creating').unsubscribe(rejectChecklist)
    expect(hookTriggered).toBe(true)
    expect((await target.observations.toArray()).map(row => row.id)).toEqual(['original'])
    expect(await loadChecklists(target)).toEqual([existing])
  })

  it('refuses replacement if another tab changed an existing record after preview', async () => {
    const db = createDb()
    await db.observations.add({ ...observation, id:'original' })
    const expected = await inspectRestoreTarget(db)
    await db.observations.update('original', { notes:'New notes', updatedAt:'2026-12-04T01:00:00Z' })
    const preview = await readBackupFile(file(raw))
    await expect(restoreBackup(preview, db, expected)).rejects.toThrow(/changed after this preview/)
    expect((await db.observations.get('original'))?.notes).toBe('New notes')
  })
})
