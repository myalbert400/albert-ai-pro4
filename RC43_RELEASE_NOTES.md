# Albert AI Pro 4.0.0 RC43

## Changes
- Hardened Google OAuth account admission: the account lookup now joins the workspace record and rejects sign-in when the workspace is suspended or deleted.
- Added a regression test for inactive workspace rejection.
- Updated package and lockfile metadata to `4.0.0-rc.43`.
- Chapa and Telebirr implementation/configuration remains untouched.

## Verification performed
- `node --check auth.js`: PASS.
- `node --check server.js`: PASS.
- `node --check pptx-export.js`: PASS.
- `node scripts/check-portal.js`: PASS.
- `npm run test:core`: PASS — 35 tests, 0 failures.
- ZIP archive integrity: checked after packaging.

## Blocked / not certified
- `npm ci --no-audit --no-fund` timed out in this environment; dependencies are not installed here.
- Full `npm test`, dependency-backed JSZip PPTX generation, and opening the exported file in PowerPoint/LibreOffice are not certified by this run.
- Live Google OAuth requires a real Google Cloud OAuth client, public HTTPS callback, configured secrets, and a migrated PostgreSQL database; no live login was performed.
- Video provider integration, browser E2E, tenant-isolation staging, independent security review, load testing, backup/restore, monitoring, and production rollback remain outstanding.

RC43 is a development candidate, not production-ready.
