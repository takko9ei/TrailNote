import Dexie, { type EntityTable } from 'dexie'
import type { Observation } from './model'
import type { StoredChecklist } from './checklists'

type StoredObservation = Observation & { localRevision?: string }

export class TrailDatabase extends Dexie {
  observations!: EntityTable<StoredObservation, 'id'>
  checklists!: EntityTable<StoredChecklist, 'id'>
  constructor(name = 'trailnote-journal') {
    super(name)
    this.version(1).stores({ observations: 'id,observedAt,species,demo' })
    this.version(2).stores({ checklists: 'id,updatedAt' })
    // Local identity changes even on a restore that reinserts the same id and timestamp.
    // Portable backups serialize explicit fields, not this marker.
    this.observations.hook('creating', (_key, row) => { row.localRevision = crypto.randomUUID() })
    this.observations.hook('updating', () => ({ localRevision: crypto.randomUUID() }))
    this.checklists.hook('creating', (_key, row) => {
      row.localLineage = crypto.randomUUID()
      row.localRevision = crypto.randomUUID()
    })
    this.checklists.hook('updating', (_changes, _key, row) => ({
      localLineage: row.localLineage,
      localRevision: crypto.randomUUID(),
    }))
  }
}

export const db = new TrailDatabase()

export async function loadJournal(database = db): Promise<StoredObservation[]> {
  return database.observations.orderBy('observedAt').reverse().toArray()
}

export class ObservationConflict extends Error {
  constructor() { super('The stored observation revision no longer matches.'); this.name = 'ObservationConflict' }
}

async function verifyObservation(expected: StoredObservation, database: TrailDatabase): Promise<number> {
  const current = await database.observations.get(expected.id)
  const timestamp = Date.parse(expected.updatedAt)
  if (!current || !Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== expected.updatedAt ||
      current.updatedAt !== expected.updatedAt || current.localRevision !== expected.localRevision) throw new ObservationConflict()
  return timestamp
}

export async function saveObservation(item: Observation, expected?: StoredObservation, database = db): Promise<StoredObservation> {
  return database.transaction('rw', database.observations, async () => {
    if (!expected) await database.observations.add(item)
    else {
      if (item.id !== expected.id) throw new ObservationConflict()
      const timestamp = Math.max(Date.now(), (await verifyObservation(expected, database)) + 1)
      if (timestamp > 8.64e15) throw new ObservationConflict()
      await database.observations.put({ ...item, updatedAt: new Date(timestamp).toISOString() })
    }
    return (await database.observations.get(item.id))!
  })
}

export async function deleteObservation(expected: StoredObservation, database = db): Promise<void> {
  await database.transaction('rw', database.observations, async () => {
    await verifyObservation(expected, database)
    await database.observations.delete(expected.id)
  })
}

export async function seedExamples(database = db): Promise<void> {
  const time = (days: number, hours: number) => {
    const date = new Date()
    date.setDate(date.getDate() - days)
    date.setHours(hours, 15, 0, 0)
    return date.toISOString()
  }
  const sample = [
    ['sample-kingfisher', 'Common Kingfisher', 'Willow Reach', 'A flash of blue skimmed the stream before it settled on an alder branch.', 1, 8],
    ['sample-heron', 'Grey Heron', 'Willow Reach', 'Stood motionless at the quiet bend, then slowly picked its way upstream.', 3, 16],
    ['sample-tit', 'Japanese Tit', 'Fernbank Woods', 'Two birds calling from the canopy after a short rain shower.', 8, 9],
  ] as const
  await database.transaction('rw', database.observations, async () => {
    for (const [id, species, place, notes, days, hour] of sample) {
      if (await database.observations.get(id)) continue
      await database.observations.add({ id, species, place, notes, observedAt: time(days, hour), updatedAt: time(days, hour), count: species === 'Japanese Tit' ? 2 : 1, photos: [], demo: true })
    }
  })
}

export async function removeExamples(database = db): Promise<void> {
  await database.observations.filter(row => row.demo === true).delete()
}
