import { db as checklistDb, type TrailDatabase } from './db'
export { TrailDatabase as ChecklistDatabase, db as checklistDb } from './db'
import { normalizeSearch, type Observation } from './model'
import { taxa } from './species'

export interface ChecklistItem { id: string; species: string; completed: boolean }
export interface Checklist {
  id: string
  name: string
  items: ChecklistItem[]
  archived: boolean
  createdAt: string
  updatedAt: string
}

export const MAX_CHECKLIST_NAME = 100
export const MAX_CHECKLIST_SPECIES = 160
export const MAX_CHECKLIST_ITEMS = 1000

const canonicalNames = new Map<string, string>()
for (const taxon of taxa) {
  for (const name of [taxon.common, taxon.japanese, taxon.chinese, taxon.scientific]) {
    const key = normalizeSearch(name)
    if (key && !canonicalNames.has(key)) canonicalNames.set(key, taxon.common)
  }
}
export function canonicalChecklistSpecies(value: string): string {
  const text = value.trim()
  return canonicalNames.get(normalizeSearch(text)) ?? text
}
export function checklistSpeciesKey(species: string): string {
  return normalizeSearch(canonicalChecklistSpecies(species))
}
export function journalSpeciesKeys(observations: readonly Observation[]): Set<string> {
  return new Set(observations.filter(row => !row.demo).map(row => checklistSpeciesKey(row.species)))
}
function boundedString(value: unknown, max: number, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new Error(`Enter a ${label} of 1–${max} characters.`)
  }
  return value.trim()
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid checklist record.')
  return value as Record<string, unknown>
}
function dateString(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error('Invalid checklist date.')
  return new Date(value).toISOString()
}

/** Validate and copy a plain, portable record without mutating the input. */
export function validateChecklist(value: unknown): Checklist {
  const row = record(value)
  if (!Array.isArray(row.items) || row.items.length > MAX_CHECKLIST_ITEMS || typeof row.archived !== 'boolean') {
    throw new Error('Invalid checklist items or archive status.')
  }
  const keys = new Set<string>(), ids = new Set<string>()
  const items: ChecklistItem[] = row.items.map(raw => {
    const item = record(raw)
    const id = boundedString(item.id, 128, 'checklist item ID')
    const species = boundedString(item.species, MAX_CHECKLIST_SPECIES, 'species name')
    // Stored labels that were distinct in an older catalog must survive both restore and edit.
    // The live add action still rejects new aliases of an existing item.
    const key = normalizeSearch(species)
    if (typeof item.completed !== 'boolean' || ids.has(id) || keys.has(key)) throw new Error('Invalid or duplicate checklist item.')
    ids.add(id); keys.add(key)
    return { id, species, completed: item.completed }
  })
  return { id: boundedString(row.id, 128, 'checklist ID'), name: boundedString(row.name, MAX_CHECKLIST_NAME, 'list name'),
    archived: row.archived, createdAt: dateString(row.createdAt), updatedAt: dateString(row.updatedAt), items }
}

export async function loadChecklists(database = checklistDb): Promise<Checklist[]> {
  return database.checklists.orderBy('updatedAt').reverse().toArray()
}
async function assertUniqueName(name: string, db: TrailDatabase, except?: string) {
  const key = normalizeSearch(name)
  if (await db.checklists.filter(row => row.id !== except && normalizeSearch(row.name) === key).first()) {
    throw new Error('A checklist already uses that name.')
  }
}
export async function createChecklist(name: string, db = checklistDb): Promise<Checklist> {
  const label = boundedString(name, MAX_CHECKLIST_NAME, 'list name')
  return db.transaction('rw', db.checklists, async () => {
    await assertUniqueName(label, db)
    const now = new Date().toISOString()
    const row: Checklist = { id: crypto.randomUUID(), name: label, items: [], archived: false, createdAt: now, updatedAt: now }
    await db.checklists.add(row)
    return row
  })
}
async function update(id: string, mutate: (row: Checklist) => void | Promise<void>, db: TrailDatabase, archiveAction = false) {
  return db.transaction('rw', db.checklists, async () => {
    const row = await db.checklists.get(id)
    if (!row) throw new Error('This checklist no longer exists.')
    if (row.archived && !archiveAction) throw new Error('Restore the checklist before editing it.')
    await mutate(row)
    row.updatedAt = new Date().toISOString()
    const next = validateChecklist(row)
    await db.checklists.put(next)
    return next
  })
}
export function renameChecklist(id: string, value: string, db = checklistDb) {
  return update(id, async row => {
    const name = boundedString(value, MAX_CHECKLIST_NAME, 'list name')
    await assertUniqueName(name, db, row.id)
    row.name = name
  }, db)
}
export function addChecklistSpecies(id: string, value: string, db = checklistDb) {
  return update(id, row => {
    const species = canonicalChecklistSpecies(boundedString(value, MAX_CHECKLIST_SPECIES, 'species name'))
    if (row.items.some(item => checklistSpeciesKey(item.species) === checklistSpeciesKey(species))) throw new Error('That species is already on this checklist.')
    if (row.items.length >= MAX_CHECKLIST_ITEMS) throw new Error(`A checklist can hold up to ${MAX_CHECKLIST_ITEMS} species.`)
    row.items.push({ id: crypto.randomUUID(), species, completed: false })
  }, db)
}
export function setChecklistCompletion(id: string, itemId: string, completed: boolean, db = checklistDb) {
  return update(id, row => {
    const item = row.items.find(target => target.id === itemId)
    if (!item) throw new Error('This species is no longer on the checklist.')
    item.completed = completed
  }, db)
}
export function removeChecklistSpecies(id: string, itemId: string, db = checklistDb) {
  return update(id, row => { row.items = row.items.filter(item => item.id !== itemId) }, db)
}
export function archiveChecklist(id: string, archived: boolean, db = checklistDb) {
  return update(id, row => { row.archived = archived }, db, true)
}
export async function deleteChecklist(id: string, db = checklistDb): Promise<void> {
  await db.checklists.delete(id)
}

/** Validate the entire set before doing one checklist-store transaction. */
export async function replaceAllChecklists(values: readonly unknown[], db = checklistDb): Promise<void> {
  if (!Array.isArray(values)) throw new Error('Invalid checklist backup.')
  const list = values.map(validateChecklist)
  const ids = new Set<string>(), names = new Set<string>()
  for (const row of list) {
    const name = normalizeSearch(row.name)
    if (ids.has(row.id) || names.has(name)) throw new Error('The checklist backup contains duplicate IDs or names.')
    ids.add(row.id); names.add(name)
  }
  await db.transaction('rw', db.checklists, async () => {
    await db.checklists.clear()
    await db.checklists.bulkAdd(list)
  })
}
