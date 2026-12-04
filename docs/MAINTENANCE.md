# TrailNote maintenance log

## 2026-12-03 23:04 JST to 2026-12-04 23:04 JST

Scope: maintain the released app in place. Prefer preserving existing records, data compatibility, and routine regressions over adding features. Work only with synthetic journals; do not migrate, delete, upload, or inspect a user's journal. Keep the offline/no-account behavior and the portable v1 backup contract. A scheduled check that finds no actionable issue does not need a commit.

### Baseline and priorities

- **Baseline verified (Dec 3):** [0.1.0 GitHub snapshot](https://github.com/takko9ei/TrailNote/commit/cf4c3187705a0953638f367bbc74f81a82395f58). The independent walkthrough found that stale edits were rejected, distinct observations survived restore, repeated CSV imports were deduplicated, and the tested PNG was recovered unchanged. On the cloud checkout, lint, 49 unit tests, production build, Chromium smoke and real-network offline tests passed again.
- **Protect round-trips:** verify that all timestamps accepted by import remain exportable after normalization. Regression fixtures must include data created by the previous release, not just newly validated input.
- **Improve release checks:** rerun dependency checks first, patch the affected development tooling without widening the Node requirement, then add a GitHub check only after the equivalent clean local checks pass. The initial production-only dependency audit reports zero; the full development audit reports three affected dependency entries. This is not evidence of three vulnerabilities in the shipped app.
- **Prioritize usability after safety:** compare narrow-screen and keyboard behavior before adding anything. The independently identified English-only interface and coarse offline map are limitations, not data-loss bugs. Fix a reproducible blocker first; defer broad translation or map redesign until it is scoped and testable.

### Per-round gate

Recheck main and the current development work first. Reproduce before changing production code; document the smallest repair, regression check, and what was not verified. Require clean install/lint/unit/build for dependency changes, and production browser checks for data or UX changes. Never force-push. Keep meaningful findings and their evidence in this log, and report final results with any remaining limits.

### Round 1: boundary timestamps and public-source housekeeping

Reproduced a v1 compatibility defect: a valid four-digit timestamp and explicit offset can normalize to the adjacent UTC day outside years 0001–9999. The previous app could restore that row, then refuse to back up the journal it had just restored. Recognize only the exact canonical timestamp forms for those two possible UTC boundary dates so existing rows survive export and another import. No schema or file format migration. The new round-trip unit test fails against the old export and passes on the fix; production Chromium at 390 px also exercised the Data import → restore → download → reopen flow. Calendar presentation of extreme years did not change.

The public repository has been independently verified via GitHub without credentials. The release note now separates repository visibility from browser-local journal data and the absence of a public deployment.

### Round 1 follow-through: development dependency hygiene

Reproduced three flagged entries in the full `npm audit` on the release dependency tree; `npm audit --omit=dev` did not flag any. Updated the test runner only, to Vitest 4.1.12, after comparing patched candidates. From a fresh snapshot with the chosen lockfile, `npm ci`, `npm run lint`, all 50 unit tests and `npm run build` passed. Both audits then returned zero findings. No production package version changed, and the generated application directory matched the pre-update build byte for byte. Tests here ran on cloud Node 24; Vitest's published range also permits the existing Node 22.12 minimum.

### Round 2: automated acceptance (Dec 4, 00:00 JST)

Added [GitHub CI](https://github.com/takko9ei/TrailNote/actions/workflows/ci.yml) for pushes and pull requests targeting `main`. The workflow uses the documented Node 22.12.0 minimum on Ubuntu 24.04, read-only repository access, pinned official actions, and no persisted checkout credentials. It runs `npm ci`, `npm run lint`, `npm test` and `npm run test:browser`. The last command builds the production app and verifies journal/photo persistence, map and checklist flows, CSV/backup, the 390 px layout, and offline behavior with synthetic data.

Verified a clean install and the complete local test sequence on Node 22.12.0 with available Chromium. The first [GitHub-hosted run](https://github.com/takko9ei/TrailNote/actions/runs/47132986775) independently passed all steps, including installation of its lockfile-matched Chromium, all 50 unit tests, and the production/offline browser checks. No app code, database, or hosting settings changed.

**Next round:** a separate Chromium reproduction at 390 px showed that reloading while a new observation has unsaved text silently drops the draft. Existing saved entries were not affected by this reproduction. Protect the deliberate browser reload/leave path where a browser supports it; do not persist drafts silently or promise mobile process-kill recovery. Verify staying preserves unsaved fields, leaving remains possible, and clean or successfully saved forms do not prompt.

### Round 3: warn before losing a draft (Dec 4, 01:00 JST)

The production editor now asks the browser for a native leave warning only while an observation is dirty. A failed or pending save keeps the protection; a committed save, explicit discard or successful deletion removes it with the editor. No draft is written to disk and the saved-data format did not change. Browser prompt wording is not customizable, and an OS force-close or process kill on mobile can still bypass it.

The added Chromium regression fails against the previous production build because no dialog appears. Against the repair it verifies that dismissing the native prompt keeps the species and notes, accepting it allows reload, and a pristine or successfully saved editor does not prompt. Cloud lint, 50 unit tests, production build, Chromium smoke and offline checks, and the independent two-tab stale-edit regression passed. [Hosted CI passed](https://github.com/takko9ei/TrailNote/actions/runs/47146653045). Firefox also passed a local run with the native-prompt assertions enabled.

**Next round:** verify this commit's hosted CI; inspect another data-safety or narrow-screen issue only if it can be reproduced. Prioritize the backup/CSV and field editing paths over cosmetic changes.

### Round 4: keep distinct CSV locations (Dec 4, 02:00 JST)

Reproduced in Data at 390 px: a CSV with two observations differing only in the supplied coordinates reported one new record and one duplicate. The preview and append transaction now apply the same rules: exact pairs still deduplicate, distinct pairs survive, and a matching row without coordinates does not duplicate a stored or same-file precise row. If only a coordinate-free row is already stored, a precise import may add a separate observation rather than editing or discarding either. Full JSON remains the lossless backup. No stored rows, schema, or file format were changed.

Both new tests failed on the previous code and passed with the fix. They cover mixed row order, redacted re-import, and rechecking against newly stored points before writing. Lint, all 52 unit tests, production build, Chromium smoke (both rows appear in the journal before restore), and offline acceptance passed. [Hosted CI passed](https://github.com/takko9ei/TrailNote/actions/runs/47158694034).

**Next round:** verify hosted CI and address a keyboard accessibility defect reproduced on the production editor at 320 px. With six species suggestions, Arrow Up wraps to the last choice but leaves it 67 px below the visible list while the input stays focused. Keep the active item visible inside the menu without jumping the editor or changing keyboard focus.

### Round 5: keep keyboard suggestions in view (Dec 4, 03:00 JST)

At 320 px, Arrow Up in a six-suggestion result selected the last species while leaving it below the visible menu. The browser now scrolls only that menu when the active option changes. The input retains keyboard focus and the editor does not move. A changed query starts its result list at the top. No changes to search scoring, saved observations, or interactions with the rest of the form.

Added a production browser check that fails on the old build. It verifies wrap in both directions, active option visibility, unchanged editor scroll, retained input focus and Escape to close; the existing multilingual selection and Enter check still run. Lint, 52 unit tests, production build, Chromium smoke and offline checks passed. [Hosted CI passed](https://github.com/takko9ei/TrailNote/actions/runs/47170170581); Firefox and Linux WebKit also passed smoke with the keyboard checks.

**Next round:** ensure GitHub automation passed, then look at keyboard focus after ending an import review. At 390 px pressing Enter on either Cancel preview or Import in the CSV review returned focus to the document body. Verify recovery for both CSV and backup flows without changing any data-operation safeguards.

### Round 6: preserve focus after file review (Dec 4, 04:00 JST)

When a keyboard user closed a completed or cancelled import review, the focused button disappeared and focus fell back to the document. The matching file picker now receives focus after the review closes and file inputs are available again. If the user moves focus elsewhere while a write is pending, the completion does not steal it. Confirmation, transaction, failure and visible result behavior are unchanged.

The production regression failed against the old build and passed with the fix for keyboard cancel and apply on both CSV and JSON. A separate Chromium check held a synthetic IndexedDB write, moved focus to Journal, then released the transaction and verified focus stayed on Journal. Lint, 52 unit tests, production build, Chromium smoke/offline and live two-tab checks passed. [Hosted CI passed](https://github.com/takko9ei/TrailNote/actions/runs/47181180369); Firefox and Linux WebKit also passed the keyboard file-review checks.

**Next round:** do a fresh-checkout file-path regression on the current tree with the larger synthetic archive and near-limit backups. Verify the hosted check and preserve the case counts and byte comparisons; change product code only if a meaningful issue is reproduced.

### Round 7: fresh-checkout archive acceptance (Dec 4, 05:00 JST)

Both isolated checkouts matched the exact [public tree](https://github.com/takko9ei/TrailNote/commit/cb08746d12a7f0b6c32bf91b58909b2c0ee1dbda); no app code changed this round. A clean install on Node 22.12.0 passed type checking and 52 unit tests. Production Chromium `npm run test:archive` preserved all 1,536 observations across six years, eight checklists, and 48 original photos (5,322,336 original bytes). A 7,504,623-byte fixture round-tripped at 1440 and 390 px. Journal and map displayed at most 24 list rows at a time without losing records, and the 320 px pagination boundary still worked. There were no third-party requests or uncaught page errors.

A separate clean checkout and Chromium `npm run test:backup-boundary` at 390 px restored and exported a 131,982,226-byte (125.87 MiB) archive with all eight original PNGs and metadata byte-exact. A valid 134,221,824-byte file was rejected before restore; a later 4 MiB synthetic original made the size preflight and full download refuse, without changing the three saved observations. All three persisted after reload and the CSV limitation was explained. Cloud timing is not a phone performance guarantee; physical iPhone Safari storage and OS process eviction remain unverified.

**Next round:** use the production build to verify field capture when browser location/storage permission is refused or unavailable, and that original images remain downloadable when preview is unsupported. Prioritize any reproducible privacy or data issue over new features.

### Round 8: field capture and original-photo fallbacks (Dec 4, 06:00 JST)

Production Chromium `tests/field-browser.cjs` passed at 390 px: explicit one-time location only, denial preserves the draft and allows manual entry, recent place labels do not reuse coordinates, and late callbacks cannot overwrite manual entry or a cancelled request. `tests/durability-browser.cjs` passed grant, refusal, rejection, unavailable API and native status reads; recording, reload and backup still worked without permission. No outside requests from either workflow.

An independent clean build of the same public tree passed `tests/photo-browser.cjs` in Chromium, Firefox and Linux WPE WebKit. The PNG decoded; both the valid 32×24 HEIC and intentionally invalid HEIC used the fallback on all three. Original filenames and complete bytes matched, and unsaved notes, keyboard focus, and 320/390 px layout survived the preview. No source changes were needed. Native Apple HEIC decoding, a real phone GPS, and OS storage eviction were not tested.

**Next round:** remove a reproducible Journal search cost at the archive ceiling without changing matching or data. In a fresh Chromium 390 px context with 10,000 synthetic records and 852 characters of mixed-language notes per record, seven search changes each produced 135–165 ms main-thread tasks (one local run, not device performance). The app recomputes normalized row text and filters on each input, even on clearing the search. Measure before/after and retain accent/multilingual behavior; bound any extra memory and leave saved records untouched.

### Round 9: reduce repeated normalization during search (Dec 4, 07:00 JST)

Journal reuses the sort order and lazily caches normalized text for the current immutable journal snapshot only. Empty queries do not normalize records. The cache is bounded by 12,000 rows and 12 Mi UTF-16 code units; entries past either cap are still searched. A committed edit, restore or sample visibility change uses a fresh selector. Matching, multilingual/accent handling, order and persisted data are unchanged.

The opt-in production benchmark (`npm run build && node tests/search-scale-browser.cjs`) exercises 10,000 observations, mixed-language search, a saved change that invalidates the old match, and the 24-row render bound. In three cloud Chromium runs each before and after, median warm query-to-paint fell from 150 to 47 ms; all 18 warm inputs made 50+ ms tasks before and none did after. The first non-empty search still pays setup and its median rose from 144 to 208 ms. These are synthetic cloud timings, not phone benchmarks. Lint, 54 unit tests, Chromium smoke, offline and the two-tab regression passed.

**Next round:** verify the hosted check and independently sample the cold-query trade-off and browser coverage. Avoid a speculative architecture change: identify whether cold search materially hurts smaller journals, and keep any follow-up focused and measured.

### Round 10: independently verify the search trade-off (Dec 4, 08:00 JST)

[Hosted CI](https://github.com/takko9ei/TrailNote/actions/runs/47212584930) passed, and Firefox and Linux WPE WebKit passed the same production smoke checks. Independent clean before/after builds ran 20 interleaved 390 px Chromium sessions, five per version and fixture size, with 852 characters of Unicode notes. With 100 observations the cold/warm medians were 48/33 → 43/34 ms; with 1,536 they were 57/50 → 53/34 ms. Those small cold differences are within frame jitter; there was no material cold penalty at these sizes. Functional results, edits, and 24-card bounds matched; no 50+ ms tasks in these smaller runs. Retain the bounded search optimization without adding a background worker or speculative preloading. The slower first query at 10,000 records remains a known trade-off.

**Next round:** in a separate 390 px production profile, 10,001 short observations made both full JSON and CSV refuse (well below 128 MiB). The JSON error promised CSV and the CSV error sent the user back to full JSON. Remove contradictory guidance and test that both safe refusals leave all observations untouched, without widening format limits or encouraging deletion. A lossless solution for journals beyond the row ceiling requires a separately designed transfer workflow.

### Round 11: honest export guidance at the row ceiling (Dec 4, 09:00 JST)

JSON preflight, JSON download and CSV download now agree when a journal is over both row caps. When only one format is known to be blocked, the other is offered conditionally with its own limits. CSV is not represented as a lossless backup; the app directs the user to keep existing records and backups. The limits, format and restore transactions did not change.

The 10,001-row unit regression failed on the previous copy and passed with the fix. In production Chromium at 390 px, all three Data controls showed a consistent refusal; zero downloads were created and all 10,001 synthetic observations survived reload. Lint, 55 unit tests, Chromium smoke/offline and the 125.87 MiB real backup boundary suite passed. Lossless full export beyond the current row cap remains an open design question.

**Next round:** finish a remaining consequence of the Round 1 year-boundary case. In a Chromium UTC profile, restoring an accepted lower-bound record produced an empty required date input, which blocked even a notes-only edit. The accepted upper-bound record also appeared after a modern date in newest-first order. Preserve both accepted instants, keep normal new-date validation, and verify sort order without reopening the backup format.

### Round 12: edit and sort accepted year-boundary records (Dec 4, 10:00 JST)

An imported timestamp that is outside the normal local editor range now shows its exact UTC value and allows a blank date to retain it. Notes and other fields can be saved without modifying that instant. Entering a replacement still uses normal calendar/timezone validation. New observations and ordinary edits still require a date. Journal, Map lists and recent places now compare actual chronology for expanded years while keeping a fast path for ordinary canonical timestamps. No database or backup format changes.

The UTC production scenario failed against the old build. It now passes all three-record sort checks, notes-only edits retaining both canonical timestamps down to milliseconds, and explicit valid replacement. New York DST and Tokyo local-year regressions still pass, as do lint, 56 unit tests, field capture, Chromium smoke and offline checks.

**Next round:** repair a common field-entry dead end reproduced on current production Chromium at 390 px: enter latitude 91 and a valid longitude, collapse Coordinates, then save. The app saves nothing but offers no usable error because the first invalid native input is hidden. Reveal the section before native validation focuses the invalid field; keep the draft and all existing validation and no-network behavior.

### Round 13: reveal invalid manual coordinates before validation (Dec 4, 11:00 JST)

Save now opens a collapsed Coordinates section if an input there fails native validation, before the browser chooses an error and focus target. This works with both clicking Save and pressing Enter in the form. Valid coordinates may remain collapsed. Existing limits, optional-coordinate rules and persistence are unchanged; attempting to save an invalid draft does not request device location.

At 390 px the regression failed before the fix. Opening only during the native invalid event worked in Chromium and Firefox but was too late for Linux WPE WebKit; the final fix acts on Save activation and lets the browser validate normally. In the focused production-build checks, all three engines revealed and focused the invalid fields, kept the draft intact, and reopened the corrected values after reload. The Chromium field suite also rechecked permission denial, granted opt-in and late geolocation callbacks. Lint, 56 unit tests, production smoke and offline checks passed. Physical iPhone Safari was not tested.

**Next round:** independently rerun production multi-tab acceptance from the published tree. Prioritize stale edits and deletes spanning backup restore, and verify the second tab retains its draft while the committed journal remains unchanged. Record the observed results; change code only if a regression is reproducible.

### Round 14: independent multi-tab data safety acceptance (Dec 4, 12:00 JST)

A fresh archive of published commit `859384b5c6a7d1188c75adc055d3a85212fc8bb6` was built under Node 22.12.0. An independent pass first checked the public branch's tree against the archive. The Chromium `npm run test:concurrency` run passed all three suites at 390 px: stale writes and confirmed deletes were rejected after newer operations (including same-timestamp restores); unsaved drafts remained available, and deleted rows were never resurrected. Live views updated without a reload, disjoint checklist edits merged, and a checklist-only restore invalidated stale backup confirmation. Chromium also exercised temporary IndexedDB read/open failure and recovery.

The existing live-tab and checklist suites also passed in Firefox and Linux WPE WebKit. In a separate synthetic Chromium check, two tabs each previewed two valid CSV rows sharing one exact point. Concurrent commits reported two inserts in one tab, one insert and one duplicate in the other. All three distinct points and their IDs were identical in backup downloads across reload; a redacted matching row was then skipped. No script errors or external HTTP requests in these scenarios. No application changes were needed. Physical iPhone Safari was not tested.

**Next round:** address a real narrow-screen map gesture conflict. In 320×568 touch emulation with no pins, an ordinary upward swipe starting inside the map could not continue down to the list; the surface consumed the gesture. The same swipe with native vertical panning enabled reached the bottom. First restore natural scrolling in the empty-map state, then check that map gestures remain intact when there are pins. Keep the offline map and data model unchanged.

### Round 15: restore page scrolling over an empty map (Dec 4, 13:00 JST)

An empty map no longer captures touch drags or suppresses native page gestures. When there are pinned sightings, direct touch panning behaves as before. Mouse and keyboard behavior, map buttons, the offline basemap, and storage are unchanged.

The new production Chromium regression in `tests/map-browser.cjs` rejected the old build. On a 320 × 568 touch profile, the original swipe was stranded at scroll position 261; the same swipe now reaches 348, the bottom of the page. In the same test, a synthetic saved pin could still be panned without scrolling the page; no third-party requests or script errors. Map and field suites also passed under Node 22.12.0; lint, 56 unit tests, production smoke and offline checks passed. Touch emulation was used; physical iPhone Safari remains unverified.

**Next round:** bring the opt-in map touch and field validation checks into hosted CI without a second build. Both found reproducible mobile failures during this maintenance window; together they ran in about nine seconds in the clean Node 22.12.0 cloud check. Confirm the exact GitHub Actions run, not just a local result.

### Round 16: run the mobile regressions in hosted CI (Dec 4, 14:00 JST)

On pushes and pull requests, hosted CI now runs the map touch and field-entry suites immediately after the existing production smoke/offline step, reusing its single build. No workflow privileges, dependencies, or application files changed. This keeps both the empty-map swipe and the hidden invalid-coordinate regressions covered on subsequent changes; pinned gesture behavior and location opt-in/denial are tested too.

An isolated checkout on Node 22.12.0 installed cleanly and passed lint, all 56 unit tests and the full browser command sequence. The two added suites took 4.2 s and 3.3 s on the local cached shell (151). The cloud machine's Playwright CDN download for the lockfile's shell (159) got HTTP 403; the exact hosted run is the acceptance gate for the pinned browser. This remains test-environment coverage, not physical Safari or GPS validation.

**Next round:** verify that a full backup's destructive replacement rolls back in a production browser when a genuine IndexedDB transaction aborts after clearing old data and before inserting all restored rows. Compare the next backup to the original, including attached bytes and checklists, then lift the fault and verify one explicit retry replaces the data. Use only isolated synthetic journals.

### Round 17: prove failed restores roll back both stores (Dec 4, 15:00 JST)

The [Round 16 hosted run](https://github.com/takko9ei/TrailNote/actions/runs/47271371404) passed both new mobile suites. This round adds a production Chromium regression: it stages a synthetic backup in the ordinary Data UI at 390 px and aborts a genuine IndexedDB transaction after successful requests show both new observations and the new checklist are present in the pending transaction and both original IDs are absent there.

The page showed `Transaction aborted`, not a success notice. The next download and the download after reload both matched the original journal, including the observation's exact data, PNG bytes and archived checklist. A single explicitly confirmed retry without the fault replaced both stores and survived reload. The regression (`npm run build && node tests/restore-rollback-browser.cjs`) now runs in hosted CI using its existing build. No application or storage code changed and no real data was used.

**Next round:** make the verified rollback actionable in the Data view. An actual interrupted restore displayed only “Transaction aborted”; verify whether the preview can be retried in place and make the message explain what happened and how to recover, without mislabeling a stale preview, changing transaction behavior or weakening confirmation.

### Round 18: distinguish interrupted restore from a stale preview (Dec 4, 16:00 JST)

The rollback gate passed in [hosted CI](https://github.com/takko9ei/TrailNote/actions/runs/47278718598). If storage aborts the restore transaction, Data now says that the existing observations, photos and checklists were not changed and points to the existing Replace button. The original preview and its explicit confirmation remain available; nothing retries automatically. Other errors, including the stale-preview refusal after another tab changes the journal, retain their original instructions. There is no change to the database or transaction.

The focused production regression failed on the previous generic “Transaction aborted” text. It now checks the new notice, independently reloads a second view of the unchanged journal to compare its backup, and explicitly retries from the same preview. Two-tab concurrency regressions separately verify that an old preview still cannot overwrite newer data.

**Next round:** simulate a partial static release under the existing repository-subpath browser fixture. A missing or invalid new asset must not replace a working offline build or its local journal. Verify that correcting the asset permits the next update and preserves the journal. Use isolated synthetic data; do not deploy.

### Round 19: reject incomplete offline updates without losing the working version (Dec 4, 17:00 JST)

[Round 18 hosted CI](https://github.com/takko9ei/TrailNote/actions/runs/47285479997) passed. The existing production offline suite now attempts two partial releases on a local repository subpath: a missing lazy Map chunk (HTTP 404) and a chunk that returns HTTP 200 but does not match its declared digest. In Chromium, Firefox and Linux WPE WebKit, both candidate workers became redundant, their cache was removed, and the old build reopened offline and rendered its saved map pin.

When the complete files were served, the next update waited for the tab with an unsaved edit to close and then activated. A fresh backup from that updated application matched the original observations and original photo exactly, excluding only the export timestamp. This regression runs through the existing hosted offline gate; there was no application change or deployment. Linux WPE WebKit coverage is not physical Safari testing.

**Next round:** use an isolated Chromium storage quota override to attempt to save a new observation with a real synthetic PNG when storage is full. Inspect whether the editor keeps the draft and attachment, whether the old journal remains intact, and whether a single manual retry succeeds when space becomes available. Do not suggest clearing site data.

### Round 20: save a photo draft after storage pressure (Dec 4, 18:00 JST)

[Round 19 hosted CI](https://github.com/takko9ei/TrailNote/actions/runs/47294562050) passed. A fresh persistent Chromium test profile saved a small existing observation, then reopened with a real browser quota override of 256 KiB on its isolated origin. An ordinary save with a browser-generated 2,202,959-byte PNG failed; the 390 px editor retained the species, notes and attachment, and a backup downloaded in a second tab after reload matched the earlier one. Removing the quota override allowed one explicit retry to save exactly one new row with the unchanged original PNG. No existing records were deleted and no product code changed.

The limit must be in effect before the database opens in the new browser session: lowering the reported quota in an already-open ephemeral profile did not make the first write fail. The reproducible persistent-profile test (`npm run build && node tests/quota-browser.cjs`) now runs in hosted Chromium CI. Its generic storage error correctly avoids claiming success but did not name storage pressure, unlike a synthetic named quota exception. This test does not establish how a phone behaves when its physical disk fills.

**Next round:** inspect the browser errors emitted in the proven failed-save path. Distinguish a demonstrated quota signal from an ambiguous abort before changing guidance. If the browser is ambiguous, preserve accurate wording and prioritize independent keyboard and mobile accessibility checks over a heuristic.

### Round 21: use the native quota cause instead of the generic wrapper (Dec 4, 19:00 JST)

[Round 20 hosted CI](https://github.com/takko9ei/TrailNote/actions/runs/47302118512) passed. In the persistent Chromium quota test, the write request reported success but its enclosing transaction aborted with a native `QuotaExceededError`. Dexie surfaced that reason as the inner error of an `AbortError`. The observation editor now recognizes this specific wrapped cause, tells the user the draft is intact, and offers freeing device space or removing an attachment from that draft. An ordinary abort still gets neutral guidance. There are no quota estimates, database changes or automatic retries.

The stronger production regression failed against the old message and passed with the change on Node 22.12.0. It checks that the focused alert names storage pressure, the exact original journal is unchanged, and the retry only saves once. Lint, all 56 unit tests, build and the independent denied-storage and generic-abort browser checks passed.

**Next round:** a separate keyboard script could not confirm focus after discarding a draft at 320 px. Compare direct focus and actual tab order at 320, 390 and 1440 px before deciding whether the application or the script is wrong. Preserve correct focus after closing the form, and retest keyboard validation using real input actions.

### Round 22: independently verify keyboard focus after closing a draft (Dec 4, 20:00 JST)

[Round 21 hosted CI](https://github.com/takko9ei/TrailNote/actions/runs/47311347451) passed. The earlier keyboard failure was in the test: it pressed Tab while the return focus was still pending on the next animation frame, then stopped before checking the result. The updated test waits for the exact focus target without moving focus. It independently opens the editor from both New observation and the empty-state Add a sighting, discards a dirty draft by keyboard, and checks that focus returns to the corresponding trigger before navigating with Shift+Tab.

The full keyboard script passed in production Chromium at 320, 390 and 1440 px, including nested modal Escape, delete confirmation, search and workspace navigation. Denied storage and failed-write cases also passed. No application code changed. The browser script now serves the already-built app on an isolated local port when run without a URL and runs in hosted CI. It does not substitute for physical-device or screen-reader checks.

**Next round:** rehearse final handoff from a fresh archive of the published tree on the documented minimum Node version. Build from the lockfile, verify the GitHub run, and repeat photo backup transfer and cross-tab protections. Record measured limitations rather than opening a feature project near the end of this maintenance window.

### Round 23: rehearse handoff from a fresh archive (Dec 4, 21:00 JST)

Built a new archive of the exact published product tree at [`8ed920c`](https://github.com/takko9ei/TrailNote/commit/8ed920c145fe0bf2dd434d7c6ecd75f753dcfca9) on Node 22.12.0. Lockfile install, TypeScript, 56 unit tests, production build, Chromium smoke and real-network offline tests passed. Its exact [GitHub run](https://github.com/takko9ei/TrailNote/actions/runs/47320860005) also passed mobile gestures, location/coordinates, rollback, quota and keyboard steps separately.

From that fresh build, the 7,504,623-byte archive transferred 1,536 synthetic observations across six years, eight checklists and 48 original photos between independent 1440 and 390 px profiles, comparing all portable fields and original bytes. Journal rendering stayed at 24 rows per page. The stale observation, checklist and restore-preview checks, live cross-tab updates, interrupted backup restore and photo retry after a real quota refusal all passed. These are separate from the earlier near-128-MiB boundary check and do not establish mobile-device performance.

**Next round:** verify the README launch and recovery instructions against the tested build, and save the maintenance handoff with clear limits and recommended priorities. No public deployment, new release tag or changes to the backup format are needed.

### Round 24: verify first run and write the handoff (Dec 4, 22:00 JST)

The [exact post-acceptance CI run](https://github.com/takko9ei/TrailNote/actions/runs/47330497468) passed. On Node 22.12.0, a fresh source archive at [`b272e1b`](https://github.com/takko9ei/TrailNote/commit/b272e1bd4d799c6b0602392e60f77a84ec55355d) installed from the lockfile and followed the README start commands. In a fresh 390 px browser profile, the development server had no offline worker. The production preview at a different port started with an empty journal. Exporting JSON from development and explicitly restoring it into production transferred the synthetic observation, and a subsequent production reload with networking disabled kept it accessible. This confirms that changing ports does not move a journal automatically. No product code or hosting configuration changed.

## Maintenance handoff (Dec 3–4, 2026 JST)

- **Protect saved records and drafts.** CSV deduplication preserves different coordinate pairs, date edits preserve imported instants, and stale tabs cannot write over newer records. Production tests aborted a restore after provisional writes to both stores, verified byte-exact rollback, and retried with explicit confirmation. A real Chromium quota override also verified that a photo draft survives a failed save and can be saved once after capacity returns.
- **Make field entry and updates less fragile.** Invalid hidden coordinates now reveal their field; an empty map no longer traps mobile scroll; focus behavior is checked at narrow and desktop widths. A broken static update cannot replace a working offline build. This includes a missing chunk and a successful response with incorrect bytes.
- **Keep the checks repeatable.** GitHub Actions installs from the lockfile on Node 22.12.0 and checks 56 unit tests plus the production app, offline migration, mobile gestures and location, interrupted restore, storage quota and keyboard access. The independent archive rehearsal exchanged 1,536 synthetic observations, 48 photos and eight checklists across profiles. A separate cloud run tested a 125.87 MiB backup and a safe refusal beyond 128 MiB.
- **What was not verified.** Physical iPhone Safari, iPhone camera originals in everyday use, operating-system eviction or termination, screen-reader behavior, and large-file speed on an actual phone remain open. Linux WebKit and touch emulation do not cover those cases. Journals are local to a browser profile and origin. There is no cloud sync, and neither full export currently handles more than 10,000 observations.
- **Recommended order next time.** First, run the critical offline, photo and backup workflows on a physical iPhone using synthetic data. Second, design a lossless transfer workflow for journals beyond the current export ceiling so users need not delete records. Then prioritize Chinese UI and a more useful offline location picker against field-use tests. Do not trade away original photos or exact record data to widen export or map coverage.

Use the [README](../README.md) for launch and backup instructions and the [QA checklist](QA.md) to repeat acceptance. There is no new hosted deployment, database migration or release tag from this maintenance window.
