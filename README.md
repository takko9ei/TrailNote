# TrailNote

A private field journal for birds and other wild things. Record a sighting with a species or provisional name, time, place, count, photos and notes. TrailNote runs as a Web app and stores records in the browser; no paid API or account is required. Explore coordinates on a bundled basemap, keep species checklists, and compare year or all-time activity.

## Run locally

Requires Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a production build and local preview:

```sh
npm run build
npm run preview
```

Use a consistent URL, including its port: a different browser profile, device, or origin opens a separate journal. Clearing site data removes that browser’s journal. There is no cloud sync; make backups before moving devices or clearing browser data.

## Record a sighting in the field

The bundled starter catalog includes 149 taxa, with 141 birds and a focus on Japan. Search by English, Japanese, Chinese, or scientific name; you can also keep a custom or uncertain name. It works offline and suggests names, not identifications. See [species name sources](docs/SPECIES-SOURCES.md).


Recent places reuse names from personal records, never their coordinates. To add your current position, open **Coordinates** and choose **Use device location** on HTTPS or localhost. TrailNote uses a one-time browser request to fill the fields; the app does not send your coordinates to a server or look up a place name. You can enter coordinates manually, clear them, or leave them blank.

Observation times display in the device’s local time zone. Editing other fields keeps the original moment, including seconds imported from a backup. A newly entered time that occurs twice when the clocks turn back uses the earlier occurrence. TrailNote asks you to change any local time skipped when the clocks move forward.

Long journals show 24 observations per page; search and sorting still use the entire journal. The map displays 12 entries at a time in each sighting list without hiding pins from the map.

Tap a journal thumbnail to open the lead photo, or tap an attachment in the editor to review any original. **Download original** keeps its bytes and metadata unchanged. If the browser cannot display a format such as HEIC, the original remains downloadable. No photo is uploaded or converted.

If another tab changes or removes an observation while you are editing it, TrailNote blocks a stale save or delete and leaves your draft open. Copy any changes you want to keep, close the stale editor, then reopen the latest observation.

When an observation has unsaved edits, supported browsers warn before reloading or leaving the page. This is not autosave: save your observation before closing the app, especially on mobile, where the operating system can stop the browser without a warning.

## Use TrailNote offline

Open the production build once while online and wait for **Ready to use offline** in the footer. Offline reloads, photo writing, maps, checklists, stats and data downloads can then work on that same origin. Use HTTPS or localhost; `npm run dev` intentionally does not register an offline worker. Keep the published files together and do not delete an older deployment's hashed assets while an update is in progress. An update waits for all TrailNote tabs to close rather than reloading a form with unsaved changes. Site data and cached app files are still subject to browser storage limits.

Open tabs in the same browser profile and on the same address share saved records. The journal, map, stats and checklist sighting hints reflect committed changes without reloading or replacing an open observation draft. If that same record changes while you edit, TrailNote keeps the draft and asks you to reopen the latest version before writing. This is not sync between devices or browser profiles.

A checklist rename or delete confirmation applies only to the version you opened. If another tab changes it, cancel the stale action and reopen the latest list. Changes to different species on the same list can still save independently. A backup restore is a replacement, even when a checklist in the file has the same name or timestamp.

## Take your data with you

In **Data → Device storage**, TrailNote shows whether this browser has marked the site as persistent. On supported browsers you can choose **Request storage protection**; there is no automatic request. This can protect against automatic cleanup, but not manual data clearing or device loss. If the browser declines, recording and backups still work. Keep a separate backup. See the [Storage Standard](https://storage.spec.whatwg.org/#persistence).


- **Full JSON backup:** up to 128 MiB (including Base64 photo data), 10,000 observations and 1,000 checklists per file. Choose **Check backup size** to see the exact encoded size before downloading. Includes exact coordinates, original photo bytes and active and archived checklists. If only the JSON byte or checklist limit is exceeded, a CSV may still fit within its own limits, but it is not a photo or checklist backup. Above 10,000 observations neither full export is available. Keep the records on this device and retain earlier backup files; do not delete observations to make an export fit. Keep backup files private if they contain sensitive locations or original photo metadata. Restore previews the file and replaces existing personal records and lists together only after explicit confirmation.
- **UTF-8 CSV:** use the downloadable template to append valid, nonduplicate observations. Limits: 8 MiB and 10,000 rows. CSV omits photos, checklist data, and original record IDs. Coordinates are omitted on export unless you opt in; place names and notes can still disclose locations. Timestamps must include a timezone. Import keeps distinct coordinate pairs but skips a matching blank-coordinate row. A precise import can add a separate row alongside an earlier coordinate-free copy; it never edits that copy. Use full JSON for a lossless backup.
- **Counting rules:** samples are not counted. Stats use the viewing device's local calendar, distinguish sightings from individual counts, and combine aliases found in the starter catalog.

## Verify

```sh
npm run lint
npm test
npm run build
```

For a manual smoke check, record a sighting with a photo and coordinates, reload, open it from the map, create a checklist, and check Stats. Then export a backup and test restore in a disposable browser profile. Sample data is opt-in and excluded from personal totals, the map, exports, and checklist journal hints.

[0.1.0 release notes](docs/RELEASE.md) · [Delivery plan](docs/PLAN.md) · [Development log](docs/PROGRESS.md) · [Maintenance log](docs/MAINTENANCE.md)

### Browser smoke test

```sh
npx playwright install chromium
npm run test:browser
npm run test:field
npm run test:time
npm run test:photo
npm run test:durability
npm run test:concurrency
npm run test:archive
```

The browser suite runs the main workflows and a production offline/update check on a localhost subpath. It defaults to Chromium; after installing the corresponding Playwright browser, run `TRAIL_BROWSER=firefox npm run test:browser` or `TRAIL_BROWSER=webkit npm run test:browser`. Set `TRAIL_BROWSER_PATH` for a custom browser executable. `CHROME_PATH` is also supported for Chromium and for the Chromium-only field suite. GitHub CI also runs the Chromium map touch and field-entry suites against that same build. To run the map checks separately, build first, then run `node tests/map-browser.cjs`. See [acceptance checks](docs/QA.md) for keyboard, storage-failure and remaining device checks.

The basemap is based on public-domain Natural Earth data. See [data provenance](public/map-license.txt). The field map is a context view, not a navigation aid.
