# Albert AI Pro RC71 — dependency preflight and reproducible install

Built from RC70. No feature changes.

- Added `scripts/preflight.js` (`npm run preflight`): checks Node.js 20+ and that every dependency is installed, with a clear "run `npm ci`" message. RC70 zips shipped empty `node_modules` folders, so `tests/pptx_export.test.js` failed with "Cannot find module 'jszip'" until dependencies were installed.
- `npm run verify:local` now runs preflight, check, smoke, core tests and the PPTX tests.
- Dockerfile uses `npm ci --omit=dev` so images match `package-lock.json`.
- Release zip excludes `node_modules`; run `npm ci` after unzipping.

## Validation status
With dependencies available: syntax check, smoke check, core tests (81) and PPTX/Office tests (6) pass. Live provider calls, Windows installation, database-backed browser flows and real DOCX/PPTX uploads remain unvalidated. Not production-certified.

Chapa and Telebirr payment work remains paused.
