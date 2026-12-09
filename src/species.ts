import { normalizeSearch } from './model'
import { japanFieldBirds } from './catalogJapan'

export interface Taxon {
  common: string
  scientific: string
  japanese: string
  chinese: string
  group: 'Bird' | 'Mammal' | 'Insect' | 'Plant' | 'Reptile'
  /** For suggestions and journal search. Exact reporting identities use the four primary names. */
  searchAliases?: readonly string[]
}

// Hand-selected starter list, not a complete taxonomic authority.
const entries: [string, string, string, string, Taxon['group']][] = [
  ['Common Kingfisher','Alcedo atthis','カワセミ','普通翠鸟','Bird'],
  ['Grey Heron','Ardea cinerea','アオサギ','苍鹭','Bird'],
  ['Little Egret','Egretta garzetta','コサギ','白鹭','Bird'],
  ['Great Egret','Ardea alba','ダイサギ','大白鹭','Bird'],
  ['Black-crowned Night Heron','Nycticorax nycticorax','ゴイサギ','夜鹭','Bird'],
  ['Daurian Redstart','Phoenicurus auroreus','ジョウビタキ','北红尾鸲','Bird'],
  ['Plumbeous Water Redstart','Phoenicurus fuliginosus','カワビタキ','红尾水鸲','Bird'],
  ['Japanese Tit','Parus minor','シジュウカラ','远东山雀','Bird'],
  ['Varied Tit','Sittiparus varius','ヤマガラ','杂色山雀','Bird'],
  ['Long-tailed Tit','Aegithalos caudatus','エナガ','银喉长尾山雀','Bird'],
  ['Japanese White-eye','Zosterops japonicus','メジロ','暗绿绣眼鸟','Bird'],
  ['Brown-eared Bulbul','Hypsipetes amaurotis','ヒヨドリ','栗耳短脚鹎','Bird'],
  ['Oriental Turtle Dove','Streptopelia orientalis','キジバト','山斑鸠','Bird'],
  ['Eurasian Tree Sparrow','Passer montanus','スズメ','麻雀','Bird'],
  ['Large-billed Crow','Corvus macrorhynchos','ハシブトガラス','大嘴乌鸦','Bird'],
  ['Carrion Crow','Corvus corone','ハシボソガラス','小嘴乌鸦','Bird'],
  ['Black Kite','Milvus migrans','トビ','黑鸢','Bird'],
  ['Mallard','Anas platyrhynchos','マガモ','绿头鸭','Bird'],
  ['Eastern Spot-billed Duck','Anas zonorhyncha','カルガモ','斑嘴鸭','Bird'],
  ['Mandarin Duck','Aix galericulata','オシドリ','鸳鸯','Bird'],
  ['Eurasian Coot','Fulica atra','オオバン','白骨顶','Bird'],
  ['Great Cormorant','Phalacrocorax carbo','カワウ','普通鸬鹚','Bird'],
  ['White Wagtail','Motacilla alba','ハクセキレイ','白鹡鸰','Bird'],
  ['Japanese Wagtail','Motacilla grandis','セグロセキレイ','日本鹡鸰','Bird'],
  ['Barn Swallow','Hirundo rustica','ツバメ','家燕','Bird'],
  ['Japanese Pygmy Woodpecker','Yungipicus kizuki','コゲラ','小星头啄木鸟','Bird'],
  ['Dusky Thrush','Turdus eunomus','ツグミ','斑鸫','Bird'],
  ['Pale Thrush','Turdus pallidus','シロハラ','白腹鸫','Bird'],
  ['Bull-headed Shrike','Lanius bucephalus','モズ','牛头伯劳','Bird'],
  ['Eurasian Jay','Garrulus glandarius','カケス','松鸦','Bird'],
  ['Black-faced Bunting','Emberiza spodocephala','アオジ','灰头鹀','Bird'],
  ['Meadow Bunting','Emberiza cioides','ホオジロ','三道眉草鹀','Bird'],
  ['Oriental Greenfinch','Chloris sinica','カワラヒワ','金翅雀','Bird'],
  ['Sika Deer','Cervus nippon','ニホンジカ','梅花鹿','Mammal'],
  ['Japanese Squirrel','Sciurus lis','ニホンリス','日本松鼠','Mammal'],
  ['Japanese Raccoon Dog','Nyctereutes viverrinus','タヌキ','日本貉','Mammal'],
  ['Asian Swallowtail','Papilio xuthus','ナミアゲハ','柑橘凤蝶','Insect'],
  ['Japanese Emperor','Sasakia charonda','オオムラサキ','大紫蛱蝶','Insect'],
  ['Japanese Maple','Acer palmatum','イロハモミジ','鸡爪槭','Plant'],
  ['Ginkgo','Ginkgo biloba','イチョウ','银杏','Plant'],
  ['Japanese Pond Turtle','Mauremys japonica','ニホンイシガメ','日本石龟','Reptile'],
]
export const taxa: readonly Taxon[] = [
  ...entries.map<Taxon>(([common, scientific, japanese, chinese, group]) => ({ common, scientific, japanese, chinese, group })),
  ...japanFieldBirds.map<Taxon>(([common, scientific, japanese, chinese, searchAliases]) => ({
    common, scientific, japanese, chinese, group: 'Bird', ...(searchAliases ? { searchAliases } : {}),
  })),
]

/** These folds support lookup only; they never merge stored observations or checklist labels. */
function searchFold(value: string): string {
  return normalizeSearch(value)
    .replace(/[\u3041-\u3096]/gu, character => String.fromCharCode(character.charCodeAt(0) + 0x60))
    .replace(/[’']/gu, '')
    .replace(/[\u2010-\u2015\u2212-]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

const searchIndex = taxa.map(item => {
  const primary = [item.common, item.scientific, item.japanese, item.chinese]
  const aliases = item.searchAliases ?? []
  return {
    item, raw: primary.map(normalizeSearch), primary: primary.map(searchFold), aliases: aliases.map(searchFold),
    journalText: [...primary, ...aliases].join(' '),
  }
})
const journalSearchByName = new Map<string, string>()
for (const { primary, aliases, journalText } of searchIndex) {
  for (const name of [...primary, ...aliases]) journalSearchByName.set(name, journalText)
}
const alphabet = new Intl.Collator('en')

export function journalSpeciesSearchText(species: string): string {
  const text = journalSearchByName.get(searchFold(species))
  // Keep the recorded spelling searchable too, including kana or punctuation variants.
  return text === undefined ? species : `${species} ${text}`
}

export function findTaxa(query: string, limit = 6): Taxon[] {
  const exact = normalizeSearch(query)
  const text = searchFold(query)
  if (!text || !(limit > 0)) return []
  const words = text.split(' ')
  const wordStarts = (label: string) => {
    const terms = label.split(' ')
    return words.every(word => terms.some(term => term.startsWith(word)))
  }
  return searchIndex.map(({ item, raw, primary, aliases }) => {
    const score = raw.includes(exact) ? 0 :
      primary.includes(text) ? 1 : aliases.includes(text) ? 2 :
      primary.some(label => label.startsWith(text)) ? 3 : aliases.some(label => label.startsWith(text)) ? 4 :
      words.length > 1 && primary.some(wordStarts) ? 5 :
      text.length > 1 && primary.some(label => label.includes(text)) ? 6 :
      text.length > 1 && aliases.some(label => label.includes(text)) ? 7 : 8
    return { item, score }
  }).filter(result => result.score < 8)
    .sort((a, b) => a.score - b.score || alphabet.compare(a.item.common, b.item.common))
    .slice(0, Math.floor(limit)).map(result => result.item)
}
