# TrailNote

A private field journal for birds and other wild things. Record a sighting with a species or provisional name, time, place, count, photos and notes. TrailNote runs as a Web app and stores records in the browser; no paid API or account is required. Explore recorded coordinates with the bundled, private basemap and keep personal species checklists with observed-in-journal hints.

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

Use a consistent URL, including its port: a different browser profile, device, or origin opens a separate journal. Clearing site data removes that browser’s journal. This version does not yet include backups, syncing, or an offline application shell, so don't use it as the only copy of irreplaceable field notes.

## Verify

```sh
npm run lint
npm test
npm run build
```

The current smoke path is: add an observation, attach a photo, reload, open the record to verify the photo and edit the note, then find it by species or place. Then try the map marker and create a checklist. Sample data is opt-in and excluded from personal totals, the map, and checklist journal hints.

[Delivery plan](docs/PLAN.md) · [Development log](docs/PROGRESS.md)

### Browser smoke test

```sh
npx playwright install chromium
npm run test:browser
```

Set `CHROME_PATH` to use an already installed Chromium or Chrome Headless Shell binary. See [acceptance checks](docs/QA.md) for coverage and remaining checks.

The basemap is based on public-domain Natural Earth data. See [data provenance](public/map-license.txt). The field map is a context view, not a navigation aid.
