import Dexie, { type EntityTable } from 'dexie'
import type { Observation } from './model'
import type { Checklist } from './checklists'

export class TrailDatabase extends Dexie {
  observations!: EntityTable<Observation, 'id'>
  checklists!: EntityTable<Checklist, 'id'>
  constructor(name = 'trailnote-journal') {
    super(name)
    this.version(1).stores({ observations: 'id,observedAt,species,demo' })
    this.version(2).stores({ checklists: 'id,updatedAt' })
  }
}

export const db = new TrailDatabase()

export async function loadJournal(database = db): Promise<Observation[]> {
  return database.observations.orderBy('observedAt').reverse().toArray()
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
