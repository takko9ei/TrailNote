import { describe, expect, it } from 'vitest'
import type { Observation } from '../src/model'
import { availableStatsYears, buildStatistics, canonicalStatsSpecies, observationCalendar, rankedBy } from '../src/stats'

function row(id: string, observedAt: string, species = 'Grey Heron', place = '', count = 1, demo = false): Observation {
  return { id, observedAt, updatedAt: observedAt, species, place, count, demo, notes: '', photos: [] }
}

describe('TrailNote statistics', () => {
  it('counts sightings and individuals separately and never counts demo rows', () => {
    const actual = buildStatistics([
      row('a', '2026-12-01T01:00:00Z', 'Grey Heron', 'Willow Reach', 8),
      row('b', '2026-12-02T01:00:00Z', 'Grey Heron', 'Willow Reach', 2),
      row('c', '2026-12-03T01:00:00Z', 'Mallard', '  willow   reach  ', 3),
      row('d', '2026-12-04T01:00:00Z', 'Varied Tit', '', 1),
      row('demo', '2030-12-04T01:00:00Z', 'Japanese Tit', 'Demo Meadow', 100, true),
    ], 'all', 'Asia/Tokyo')
    expect(actual).toMatchObject({ sightings: 4, individuals: 14, unnamedPlaces: 1 })
    expect(actual.places).toEqual([{ key: 'willow reach', label: 'Willow Reach', sightings: 3, individuals: 13 }])
    expect(actual.species).toHaveLength(3)
    expect(actual.chart.at(-1)).toMatchObject({ label: 'December 2026', sightings: 4, individuals: 14 })
  })

  it('merges known common, scientific, Japanese and Chinese aliases without guessing partial names', () => {
    const names = [' Common Kingfisher ', 'alcedo  atthis', 'カワセミ', '普通翠鸟']
    const observedAt = '2026-12-01T01:00:00Z'
    const statistics = buildStatistics([
      ...names.map((name, index) => row(String(index), observedAt, name)),
      row('unknown', observedAt, 'Kingfisher'),
    ], 'all', 'UTC')
    expect(statistics.species).toEqual([
      { key: 'taxon:alcedo atthis', label: 'Common Kingfisher', detail: 'Alcedo atthis', sightings: 4, individuals: 4 },
      { key: 'custom:kingfisher', label: 'Kingfisher', sightings: 1, individuals: 1 },
    ])
    expect(canonicalStatsSpecies('ハ').key).not.toEqual(canonicalStatsSpecies('バ').key)
  })

  it('uses the calendar of the viewing time zone at month/year boundaries', () => {
    const instant = '2026-12-31T16:00:00Z'
    expect(observationCalendar(instant, 'Asia/Tokyo')).toEqual({ year: 2027, month: 1 })
    expect(observationCalendar(instant, 'America/Los_Angeles')).toEqual({ year: 2026, month: 12 })
    const observations = [
      row('boundary', instant),
      row('earlier', '2026-08-01T07:00:00Z'),
      row('sample', '2028-01-01T01:00:00Z', 'Sika Deer', '', 7, true),
    ]
    expect(availableStatsYears(observations, 'Asia/Tokyo')).toEqual([2027, 2026])
    expect(availableStatsYears(observations, 'America/Los_Angeles')).toEqual([2026])
    const stats = buildStatistics(observations, 2027, 'Asia/Tokyo')
    expect(stats.sightings).toBe(1)
    expect(stats.chart).toHaveLength(12)
    expect(stats.chart[0]).toMatchObject({ label: 'January 2027', sightings: 1 })
    expect(stats.chart[11]).toMatchObject({ label: 'December 2027', sightings: 0 })
    expect(buildStatistics(observations, 2027, 'America/Los_Angeles').sightings).toBe(0)
  })

  it('keeps empty time buckets and bounds the all-time chart for long histories', () => {
    const short = buildStatistics([row('old', '2024-02-03T10:01:00Z'), row('new', '2026-01-01T10:01:00Z')], 'all', 'UTC')
    expect(short.chart.map(p => [p.label, p.sightings])).toEqual([['2024', 1], ['2025', 0], ['2026', 1]])
    const long = buildStatistics([row('old', '1890-02-03T10:01:00Z'), row('new', '2026-01-01T10:01:00Z')], 'all', 'UTC')
    expect(long.chart.length).toBeLessThanOrEqual(12)
    expect(long.chart.reduce((sum, point) => sum + point.sightings, 0)).toBe(2)
  })

  it('reports bad dates separately and ranks by the requested measure', () => {
    const rows = [row('a', '2026-01-01T12:01:00Z', 'Grey Heron', '', 1),
      row('b', '2026-02-01T12:01:00Z', 'Grey Heron', '', 1),
      row('c', '2026-03-01T12:01:00Z', 'Common Kingfisher', '', 8),
      row('bad', 'not a date', 'Japanese Tit', 'Hidden Meadow', 11)]
    const stats = buildStatistics(rows, 'all', 'UTC')
    expect(stats.invalidDates).toBe(1)
    expect(stats.sightings).toBe(3)
    expect(rankedBy(stats.species, 'sightings')[0].label).toBe('Grey Heron')
    expect(rankedBy(stats.species, 'individuals')[0].label).toBe('Common Kingfisher')
  })
})
