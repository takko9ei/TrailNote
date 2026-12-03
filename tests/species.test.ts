import { describe, expect, it } from 'vitest'
import { japanFieldBirds } from '../src/catalogJapan'
import { normalizeSearch } from '../src/model'
import { findTaxa, taxa } from '../src/species'
import { canonicalStatsSpecies } from '../src/stats'

describe('Japan field bird catalog', () => {
  it('has at least 100 curated additions with complete primary names and one row per scientific species', () => {
    expect(japanFieldBirds.length).toBeGreaterThanOrEqual(100)
    expect(taxa.filter(taxon => taxon.group === 'Bird')).toHaveLength(33 + japanFieldBirds.length)
    expect(new Set(taxa.map(taxon => normalizeSearch(taxon.scientific))).size).toBe(taxa.length)
    const owners = new Map<string, string>()
    for (const taxon of taxa) {
      for (const name of [taxon.common, taxon.scientific, taxon.japanese, taxon.chinese]) {
        const key = normalizeSearch(name)
        expect(key).not.toBe('')
        expect(owners.get(key) ?? taxon.scientific, name).toBe(taxon.scientific)
        owners.set(key, taxon.scientific)
      }
    }
    for (const taxon of taxa) {
      for (const name of taxon.searchAliases ?? []) {
        const key = normalizeSearch(name)
        expect(owners.get(key) ?? taxon.scientific, name).toBe(taxon.scientific)
        owners.set(key, taxon.scientific)
      }
    }
  })

  it('finds four primary languages, hiragana and half-width kana', () => {
    for (const query of ['Japanese Bush Warbler', 'Horornis diphone', 'ウグイス', 'うぐいす', 'ｳｸﾞｲｽ', '日本树莺']) {
      expect(findTaxa(query)[0]?.scientific, query).toBe('Horornis diphone')
    }
    expect(findTaxa('かわせみ')[0]?.scientific).toBe('Alcedo atthis')
    expect(findTaxa('Harlequin Duck')).toEqual([])
  })

  it('handles equivalent punctuation and word-prefix lookup without making fuzzy names identities', () => {
    expect(findTaxa('blue and white flycatcher')[0]?.scientific).toBe('Cyanoptila cyanomelana')
    expect(findTaxa('blue white fly')[0]?.scientific).toBe('Cyanoptila cyanomelana')
    expect(findTaxa('Steller’s   Sea Eagle')[0]?.scientific).toBe('Haliaeetus pelagicus')
    expect(findTaxa('Goosander')[0]?.scientific).toBe('Mergus merganser')
    expect(findTaxa('紅嘴鷗')[0]?.scientific).toBe('Chroicocephalus ridibundus')
    expect(findTaxa('ドバト')[0]?.scientific).toBe('Columba livia')
    expect(canonicalStatsSpecies('Goosander').key).toBe('custom:goosander')
    expect(canonicalStatsSpecies('うぐいす').key).toBe('custom:うぐいす')
    expect(canonicalStatsSpecies('ウグイス').key).toBe('taxon:horornis diphone')
    expect(canonicalStatsSpecies('カワセミ').key).toBe('taxon:alcedo atthis')
  })

  it('ranks exact primary text above a broad family match and bounds suggestion count', () => {
    expect(findTaxa('Japanese Tit')[0]?.scientific).toBe('Parus minor')
    expect(findTaxa('tit', 3)).toHaveLength(3)
    expect(findTaxa('tit', -1)).toEqual([])
    expect(findTaxa(' ')).toEqual([])
  })
})
