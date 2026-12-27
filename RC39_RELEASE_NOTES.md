# Albert AI Pro 4.0.0 RC39

## Purpose
RC39 is a verification-focused handoff built from the supplied RC38 source. It does not claim new production functionality.

## Changes
- Updated package and lockfile version metadata to `4.0.0-rc.39`.
- Added `npm run test:core` to run the 26 dependency-light regression tests that were executable in this environment.
- Added `npm run test:pptx` as an explicit isolated command for the JSZip-backed PowerPoint generation test.
- Added `npm run verify:local` to run syntax checks, the source smoke check, and the executable core regression suite.

## Verification performed in this environment
- `npm run check`: PASS.
- `npm run smoke`: PASS (`RC15 source smoke check passed`).
- `npm run test:core`: PASS — 26 tests, 0 failures.
- ZIP archive integrity: PASS (checked after packaging).

## Blocked / not verified
- `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` did not complete within the available execution window.
- `npm run test:pptx` was not run because `jszip` was not installed in the environment.
- PowerPoint file generation/opening is therefore NOT certified end-to-end in RC39.
- Live browser E2E, PostgreSQL staging, Google OAuth, real video provider integration, tenant-isolation penetration tests, load tests, and backup/restore tests were NOT RUN.

## Payment constraint
Chapa and Telebirr code/configuration remains untouched and paused.

## Production status
This release is not production-certified. Complete dependency installation, PowerPoint test, and the listed staging/security checks before production deployment.
