# TrailNote release acceptance

Record PASS / FAIL / NOT RUN, the tested commit, device/browser, and evidence for each relevant gate in the project progress log. Synthetic records only; never use real user locations or photos to exercise QA. A checked automated test is not a claim of testing physical devices.

## Day 1: journal (P0)

| Check | Procedure and expected result |
| --- | --- |
| Fresh data and examples | New browser profile starts empty. Adding sample records requires a click, is idempotent, does not change personal metrics, and removal does not erase a personal record. |
| Full create/edit/delete loop | At 1440×900 and 390×844, create a record with species, local time, count, a place, coordinates, a Unicode multiline note and two synthetic images. Reload and open it. Change only the place and remove one photo, save and reload. Verify the other fields/photo survive, there is exactly one record, and delete requires a second action. Reload and verify deletion. |
| Validation and recovery | Submit blank/whitespace-only species, clear time, try count 0, 1.5 and above maximum, and try only one coordinate/out-of-range values. Show a specific message and preserve an editable draft; accept (0, 0). Cancel a dirty form; confirm Keep editing and then Discard separately. Simulate persistence denied/quota full; never report false success or replace an existing saved record. |
| Photos | Upload JPEG, PNG, and an iPhone-origin HEIC sample; unsupported device/format gets a clear fallback with the original preserved. Reject 0-byte, oversize, unsupported types, and >6 attachments without erasing already selected files. Verify photo rendering and stored bytes after reload. |
| Time | Use a Tokyo-configured browser; save 23:55 near a date boundary, reload, edit, and compare the displayed local date/time. Also run in a DST zone; document handling of spring gaps and fall overlaps. |
| Search and keyboard | One phrase matching place and notes should find the expected record. Try accent variants and search miss to expose Clear search. In species selection, test English/Japanese/Chinese/scientific names and a custom species. Exercise Tab, Shift+Tab, arrow keys, Enter and Escape. Check focus does not escape the modal and returns to the launching control on close. |
| Mobile fit | On 390px and 320px screens, exercise real input focus and the on-screen keyboard; verify Save and Cancel can be reached, no sideways scrolling, usable touch targets, long species names wrap, and newest sort still works. Test Safari on iOS when available. |
| Privacy | Inspect actual network requests from a clean browser through CRUD, photo preview and coordinate entry. No third-party requests with core features and no location permission dialog on initial load. No journal, coordinate, note, photo or EXIF data in a remote request. A denied optional permission must not prevent manual entry. |

## Next milestones

| Area | Release gate |
| --- | --- |
| Map | Records with coordinates appear at correct positions; include (0, 0), high latitudes, antimeridian and duplicate points. Records without coordinates still appear in the journal. Keyboard/list alternative opens the same item. With network offline or any optional basemap disabled, pins and accessible place labels remain useful. External basemap requires explicit opt-in, clear attribution, no sending record contents, and an explanation that tile requests reveal approximate viewed area. |
| Lists and stats | Create/rename/delete a checklist and toggle items one at a time. Observation editing/deletion updates recorded status, metrics and filter result; checklist deletion does not erase journal data. Validate unique taxa vs unique records vs sum of counts using small hand-calculated fixtures, mixed case/aliases, dates across New Year, optional places and no sample record leakage. |
| Complete backup | Export records, original photo bytes, checklist contents and catalog overrides into the supported backup. Restore into a second clean profile, compare all fields and photo SHA-256. Preview counts first; cancellation or one malformed record leaves all prior data unchanged. Test duplicate IDs, unsupported backup versions, interrupted imports, full quota, and no object URL persisted in a portable file. |
| CSV | Round-trip edits with UTF-8, BOM, Japanese/Chinese, commas, quotes, CRLF and embedded newlines. Confirm invalid rows report their row number, duplicate reimport behavior is deterministic, and spreadsheet-formula-leading cells cannot be executed on export. Explain which data CSV does not preserve and link users to full backup. |
| Release | Fresh checkout and documented dependency install, type check, test and production build. Start the built app, run desktop and 390px browser smoke, then inspect keyboard/Safari manually. Record version, commit, known limitations and evidence. No paid services or user records in fixtures. |

## Running the Day 1 smoke

From an environment that can start Chromium, install Playwright separately (or use an existing installation). Run `npm run build` and `npm run preview -- --host 127.0.0.1`, then:

```sh
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/qa-journal.mjs
```

Optional overrides: `TRAILNOTE_URL`, `CHROME_PATH`, `QA_SCREENSHOT_DIR`. The script opens a fresh Chromium context per viewport and uses no personal data. An engine launch restriction, absent browser binary, or preview server failure is NOT RUN, not an app failure. For the managed cloud, use a purpose-built browser preview if it can reach the test build, or GitHub Actions with an isolated Playwright Chromium installation; a local desktop is optional, not required by TrailNote.

### Managed Linux alternative

Chrome Headless Shell is sufficient for this site's acceptance checks. It does not need a signed-in Chrome profile. Download the matching official Chrome for Testing “chrome-headless-shell-linux64” artifact when standard Chromium cannot launch; use its executable as CHROME_PATH. Start Vite preview and Playwright in the **same shell invocation** if separate terminal commands have separate loopback networking contexts. The downloaded browser is an execution dependency, not a TrailNote dependency.

## Keyboard and storage-failure regression

Run `scripts/qa-accessibility-journal.mjs` against the built preview with the same Playwright and browser environment variables as the journal smoke. It uses synthetic data and checks keyboard-only journal flow and workspace navigation at desktop, 390px, and 320px: skip link, combobox arrow selection, cancel/discard, delete confirmation, focus confinement/return, and search. The fixtures inject IndexedDB access denial, quota failure, and transaction aborts through Chromium's actual browser interfaces. An error must retain the draft or previously saved record, must not announce success, and must allow a safe retry. These tests do not substitute for physical iOS/Safari, real operating-system disk exhaustion, or assistive-technology walkthrough.

## Field browser regression

Run `npm run test:field` to rebuild and exercise the 390px Chromium touch profile. It tests explicit location requests with granted and denied permissions, use of real journal place names without stored coordinates, persistence, and ignored results after cancellation or manual edit. It uses Playwright synthetic coordinates and does not test a physical GPS sensor or the operating system's permission prompt.

## Observation time and calendar boundaries

Run `npm run test:time` in Chromium. The production workflow imports and saves exact instants in Playwright contexts for `America/New_York` and `Asia/Tokyo`. A notes-only edit in the repeated fall hour preserves the original later occurrence and milliseconds. Newly entered repeated times use the earlier occurrence; nonexistent spring times are rejected without losing the draft. A UTC timestamp on December 31 appears in the coming local year in Tokyo, including in Stats.

## Cross-engine smoke

The main and offline browser suites accept `TRAIL_BROWSER=chromium|firefox|webkit`. The WebKit runner uses a fresh writable disk profile, then removes it. The cloud Linux WebKit build's ephemeral profiles reject IndexedDB Blob/File writes even in a minimal raw IndexedDB check, so the smoke test deliberately does not use an ephemeral profile. The Linux WPE WebKit result is not an iOS/macOS Safari result.

## Multi-year archive rehearsal

Run `npm run test:archive` with Chromium. The production UI restores and exports the same 1,536 observations over six years, 48 original PNG files (36 distinct), and eight active/archived checklists in two isolated profiles (1440px desktop and 390px mobile). The second profile restores the file exported by the first. Compare every exported field and every photo's Base64 bytes, and verify the Unicode search, decoded photo, map pinned/missing counts, annual totals, and checklist completion screens. The comparison ignores only the new backup's export timestamp. Logs include observed timings and DOM card count, not performance guarantees. This is not a test of physical devices or the 128 MiB cap.

The scale suite also exercises journal and map pagination and confirms the full archive remains searchable and exportable. At most 24 journal cards and 12 rows per map list should render at once. It checks keyboard paging, last-page deletion and clamping, sort/search reset, and expanded map and pager layout at 320px.

## Photo-heavy backup limit

Run `npm run test:backup-boundary` separately from other browser suites. The opt-in Chromium script uses temporary on-disk fixtures and a 390px viewport to restore and export a 131,982,226-byte file, compare each of eight valid original PNGs by SHA-256, and confirm the estimated byte count matches the file. It rejects an actual 134,221,824-byte file and refuses to export after a further 4 MiB photo takes the journal over the limit; all records survive reload. The fixture was verified on a cloud desktop, not a physical phone. Preparing such an archive takes significant memory; it is not included in the regular smoke script.

## Original photo preview

Run `npm run test:photo` (optionally with `TRAIL_BROWSER=firefox` or `TRAIL_BROWSER=webkit`). The test uses a valid synthetic PNG, a locally generated, independently decoded 32×24 HEIC, and a deliberately malformed attachment. It verifies keyboard activation and focus return, preserving a draft when a nested photo dialog closes, narrow widths, and exact original downloads for all three files. Lack of an HEIC decoder is allowed only if the fallback message appears and the unmodified original downloads. The offline suite additionally disconnects the server and checks a saved original can still be previewed and downloaded. A real iPhone camera and physical iOS Safari are not covered.

## Device storage

Run `npm run test:durability` with Chromium. It checks 390px status, a real read-only `persisted()` query, and injected grant, deny, rejection and absent-API outcomes. Only a trusted button activation may call `persist()`; opening Data, saving observations, reloads and file backups must not call it. The same fixture verifies record reload and backup integrity regardless of outcome. The test does not prove a real browser will grant persistence or simulate actual operating-system storage eviction.

## Concurrent edits and restores

Run `npm run test:concurrency` in Chromium. The two tabs share an actual IndexedDB instance. Stale saves and confirmed deletes must not overwrite a newer version. A concurrent full restore using the same portable ID and timestamp must still make a previously open editor stale. Verify the losing editor keeps its draft and that a stale save never resurrects a deleted record. The portable backup format does not include local revision markers.

The same command runs the live-tab check. Keep a second tab open on the same origin while writing from the first: journal results, map places, statistics, and the checklist's journal hint update without a reload. A focused dirty notes field and the active journal search stay put. Data exports the current committed state, and a backup staged before a concurrent modification remains guarded rather than silently adopting a new restore target. The standalone live-tab script also accepts `TRAIL_BROWSER=firefox` or `TRAIL_BROWSER=webkit`; the injected IndexedDB faults are Chromium-only.

The checklist check stages a deletion in one tab and renames the list in another. The stale confirmation must not delete the renamed list. Restoring a list with the same portable ID and timestamps must reject an old rename and invalidate a separate, already-open backup preview. Keep the old rename draft, merge unrelated species additions, and export no local checklist identity markers.
