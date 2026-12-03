# Species data and sources

TrailNote ships an offline starter catalog, not a taxonomic authority, geographic checklist, or identification tool. The original 41 taxa are unchanged. This expansion adds 108 independently selected birds (149 taxa total, including 141 birds). It spans waterfowl, wetland/coast birds, raptors, owls, and woodland/town birds. No locations, coordinates, external workbook, descriptions, images, or API data requests are included.

## How names were checked

- **Japanese names, taxonomic scope, and scientific spelling:** [Ornithological Society of Japan, Check-list of Japanese Birds, 8th revised edition](https://ornithology.jp/en/publications.html), [official species table, 8 October 2024 v1](https://ornithology.jp/materials/checklist/jpbirdlist8ed_ver1.xlsx), sheet リスト, species rows only. The workbook’s instructions allow adaptation at the user’s responsibility. The workbook was used as a reference and is not redistributed.
- **Independent lookup for Japanese/scientific pairs:** [Japan Bird Research Association's BirdNote species list](https://birdwatch.bird-research.jp/species_list), 5 January 2025 version, sheet 種名. Its checklist notes also illustrate why an older broad name may be unsafe to turn into an exact alias after a split.
- **English and simplified Chinese:** Gill, Donsker and Rasmussen (eds.), [IOC World Bird List 13.2](https://doi.org/10.14344/IOC.ML.13), [multilingual workbook 13.2_c](https://worldbirdnames.org/Multiling%20IOC%2013.2_c.xlsx), sheet List. The IOC workbook credits Jian Mei and Zheng Zuoxin's nomenclature for simplified Chinese, and Ching-Sung Juan/Wild Bird Society of Taipei and Jian Mei among the traditional Chinese references. A small number of specific traditional spellings in the workbook are retained as **search-only** aliases. No source ordering or complete dataset is incorporated.
- **Goosander** is a search-only synonym of Common Merganser, checked against the [BTO account for *Mergus merganser*](https://www.bto.org/learn/about-birds/birdfacts/goosander). The long official Japanese label for Rock Dove reflects OSJ Part B's combined name; either カワラバト or ドバト can locate it by search. Rose-ringed Parakeet is also in Part B. These two are included for field recognition, not represented as native populations.

Rows were joined on the exact species-level scientific binomial, not a translated common name. We left out cattle-egret names because OSJ's アマサギ and the narrower IOC Western Cattle Egret name did not describe the same general scope. We did not add approximate or pre-split common names for other taxa. The Bluetail/Robin labels are those of the matched workbook rows, not synonyms for related splits.

## Row references

These are the OSJ checklist's species numbers (種番号), listed in the same manually selected group order as `src/catalogJapan.ts`. Match each number and the corresponding binomial in the source table; subspecies rows are not used.

- **Waterfowl and grebes** (Part A, 23): 3, 17, 16, 12, 2, 18, 23, 26, 27, 28, 29, 34, 35, 39, 43, 44, 55, 58, 59, 117, 119, 121, 120.
- **Coast, sea, river and wetland birds** (Part A, 28): 293, 296, 314, 313, 213, 221, 222, 227, 241, 233, 231, 135, 131, 165, 164, 163, 149, 144, 188, 190, 192, 198, 194, 183, 100, 15, 114, 573.
- **Raptors, owls, gamebirds, cuckoos and woodpeckers** (Part A, 22): 343, 407, 402, 361, 360, 352, 366, 344, 369, 372, 373, 377, 376, 7, 5, 93, 83, 80, 379, 394, 398, 399.
- **Woodland, grassland and town birds** (Part A, 33): 429, 438, 439, 440, 445, 444, 464, 502, 503, 504, 505, 507, 509, 527, 564, 537, 550, 539, 556, 545, 544, 584, 591, 597, 613, 607, 611, 598, 600, 625, 626, 637, 634.
- **Established introductions in OSJ Part B** (Part B, 2): 11, 19.

## Search and existing records

Suggestions accept English words, the binomial, Japanese kana (including hiragana/half-width input), simplified Chinese, and a small set of clearly mapped alternate spellings. Punctuation/partial-word matches are suggestions only. They never rewrite observations or change the exact-alias rule used for statistics. Manually stored labels remain intact. Historical checklists can retain different saved labels which a newer catalog now recognises as the same taxon; a new duplicate using an exact catalog name is still rejected. Custom labels remain possible for species not in this list.
