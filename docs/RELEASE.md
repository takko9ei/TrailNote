# TrailNote 0.1.0

Delivered ahead of the original five-day window. TrailNote is a browser-local field journal with responsive desktop and phone layouts, an offline multilingual catalog and map, photos, checklists, statistics, and portable JSON and CSV workflows. It requires no paid service, sign-in or server database. The source repository is public; the app itself is not hosted publicly, and changing repository visibility does not publish any journal data.

## Acceptance

Product source verified: [GitHub revision `744ea27`](https://github.com/takko9ei/TrailNote/commit/744ea27997e3794c5089ea2cf854ff81d19d0beb). In a clean source snapshot, `npm ci`, TypeScript, 49 unit tests and `npm run build` passed. Production Chromium passed the main workflow, real-network offline reload/update, location permission handling, photo review, storage recovery, multiple-tab conflicts and local-time fidelity. Firefox and Linux WPE WebKit also passed the main and real-network offline production workflows. Journal and keyboard/storage recovery scripts passed using the actual Vite preview at widths from 320 to 1440 px. Desktop and phone captures contain synthetic observations only.

- Year-spanning backup: 1,536 records, 48 original photos and eight checklists; exact records and original bytes survived two independent browser profiles at desktop and phone widths.
- Photo-heavy backup: a 131,982,226-byte archive round-tripped eight full originals. A real file past 128 MiB was rejected. When adding another original put the journal over the export limit, the app reported it before encoding and retained the records.
- Stale edits, checklist operations and backup previews: conflicting actions cannot replace the newer committed state, and an observation editor's draft remains open.

## Scope and limits

Storage is tied to this browser profile and web address. It does not sync across devices. Export backups before clearing site data or switching devices; CSV does not preserve original photos or checklists. The simplified basemap displays geography and recorded points but is not a street or trail routing map. After a first successful visit to the production build on HTTPS or localhost, core views can work offline. Physical iOS Safari, hardware positioning, OS storage eviction, and assistive technology beyond scripted keyboard/semantic checks were not tested. A phone may have less memory than the cloud test environment for a near-limit archive. Some browsers cannot decode HEIC; the original still downloads unchanged.

[Run instructions](../README.md) · [Development log](PROGRESS.md) · [Repeat the checks](QA.md)
