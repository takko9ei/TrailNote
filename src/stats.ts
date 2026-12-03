import { normalizeSearch, type Observation } from './model'
import { taxa } from './species'

export type StatsPeriod = number | 'all'
export type StatsMetric = 'sightings' | 'individuals'

export interface StatsCount {
  sightings: number
  individuals: number
}

export interface StatsRankRow extends StatsCount {
  key: string
  label: string
  detail?: string
}

export interface TrendPoint extends StatsCount {
  id: string
  label: string
  shortLabel: string
}

const taxonAliases = new Map<string, (typeof taxa)[number]>()
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const timezoneParts = new Map<string, Intl.DateTimeFormat>()
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
for (const taxon of taxa) {
  for (const alias of [taxon.common, taxon.scientific, taxon.japanese, taxon.chinese]) {
    const key = nameKey(alias)
    if (key && !taxonAliases.has(key)) taxonAliases.set(key, taxon)
  }
}

function nameKey(value: string) {
  return normalizeSearch(value).replace(/\s+/gu, ' ')
}

export function canonicalStatsSpecies(name: string) {
  const key = nameKey(name)
  const taxon = taxonAliases.get(key)
  return taxon ? { key: `taxon:${nameKey(taxon.scientific)}`, label: taxon.common, detail: taxon.scientific } :
    { key: `custom:${key}`, label: name.trim().replace(/\s+/gu, ' ') || 'Unknown taxon' }
}

export function observationCalendar(value: string, timeZone?: string): { year: number; month: number } | null {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  if (!timeZone) return { year: date.getFullYear(), month: date.getMonth() + 1 }
  let formatter = timezoneParts.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', { timeZone, year: 'numeric', month: 'numeric', era: 'short' })
    timezoneParts.set(timeZone, formatter)
  }
  const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]))
  const year = Number(parts.year)
  return { year: parts.era === 'BC' ? 1 - year : year, month: Number(parts.month) }
}

export function availableStatsYears(observations: readonly Observation[], timeZone?: string): number[] {
  const years = new Set<number>()
  for (const row of observations) {
    if (row.demo) continue
    const local = observationCalendar(row.observedAt, timeZone)
    if (local) years.add(local.year)
  }
  return [...years].sort((a, b) => b - a)
}

export function rankedBy(rows: readonly StatsRankRow[], metric: StatsMetric): StatsRankRow[] {
  const second: StatsMetric = metric === 'sightings' ? 'individuals' : 'sightings'
  return [...rows].sort((a, b) => b[metric] - a[metric] || b[second] - a[second] || collator.compare(a.label, b.label))
}

export function buildStatistics(observations: readonly Observation[], period: StatsPeriod, timeZone?: string) {
  const species = new Map<string, StatsRankRow>(), places = new Map<string, StatsRankRow>()
  const annual = new Map<number, StatsCount>()
  const monthly = new Map<number, StatsCount>()
  let sightings = 0, individuals = 0, unnamedPlaces = 0, invalidDates = 0
  const countInto = (target: StatsCount, n: number) => { target.sightings++; target.individuals += n }
  function rankInto(target: Map<string, StatsRankRow>, identity: { key: string; label: string; detail?: string }, n: number) {
    const existing = target.get(identity.key) ?? { ...identity, sightings: 0, individuals: 0 }
    countInto(existing, n)
    target.set(identity.key, existing)
  }
  function countPeriod(target: Map<number, StatsCount>, key: number, n: number) {
    const bucket = target.get(key) ?? { sightings: 0, individuals: 0 }
    countInto(bucket, n)
    target.set(key, bucket)
  }
  for (const row of observations) {
    if (row.demo) continue
    const local = observationCalendar(row.observedAt, timeZone)
    if (!local) { invalidDates++; continue }
    if (period !== 'all' && local.year !== period) continue
    const n = Number.isSafeInteger(row.count) && row.count > 0 ? row.count : 0
    sightings++; individuals += n
    countPeriod(annual, local.year, n)
    countPeriod(monthly, local.month, n)
    rankInto(species, canonicalStatsSpecies(row.species), n)
    const place = nameKey(row.place)
    if (place) rankInto(places, { key: place, label: row.place.trim().replace(/\s+/gu, ' ') }, n)
    else unnamedPlaces++
  }

  const chart: TrendPoint[] = []
  if (period !== 'all' || annual.size === 1) {
    const year = period === 'all' ? annual.keys().next().value : period
    months.forEach((name, index) => chart.push({
      id: `${year}-${index + 1}`, label: `${name} ${year}`, shortLabel: name.slice(0, 3),
      ...(monthly.get(index + 1) ?? { sightings: 0, individuals: 0 }),
    }))
  } else if (annual.size > 0) {
    const years = [...annual.keys()].sort((a, b) => a - b)
    const first = years[0], last = years[years.length - 1]
    const seriesStep = Math.max(1, Math.ceil((last - first + 1) / 12))
    for (let from = first; from <= last; from += seriesStep) {
      const to = Math.min(last, from + seriesStep - 1)
      const label = from === to ? String(from) : `${from}–${to}`
      const bucket = { sightings: 0, individuals: 0 }
      for (const year of years) if (year >= from && year <= to) {
        const count = annual.get(year)!
        bucket.sightings += count.sightings; bucket.individuals += count.individuals
      }
      chart.push({ id: label, label, shortLabel: from === to ? label : `${from}+`, ...bucket })
    }
  }
  return { sightings, individuals, species: [...species.values()], places: [...places.values()], unnamedPlaces, invalidDates, chart }
}
