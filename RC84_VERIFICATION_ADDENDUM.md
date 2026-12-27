# RC84 Verification Addendum — 2026-12-27

## Source checks
- `npm run check`: PASS.
- `npm run smoke`: PASS.
- `npm run test:core`: PASS — 106 tests, 0 failures.
- `npm run test:pptx`: PASS — 2 tests, 0 failures. The test used the environment's available JSZip 3.10.1 package through a temporary local symlink; no project source or package manifest was changed for this workaround.

## Dependency installation limitation
- `npm ci --ignore-scripts --no-audit --no-fund` did not finish in the isolated verification environment (timed out).
- `npm run verify:local` therefore stops at preflight because several runtime dependencies are not fully installed in this environment.
- The JSZip workaround above validates PPTX generation code, but it is not a substitute for a clean `npm ci` on the target Windows machine.

## Not certified in this environment
- Live PostgreSQL migrations, owner bootstrap, session persistence, and backup/restore.
- Live Gemini, Cloudflare image, and Replicate video API requests.
- Google OAuth callback with real credentials.
- Browser end-to-end testing on Windows/mobile and production deployment/security/load testing.
- Chapa and Telebirr remain paused and are not implemented.

## Required release gate
On the target Windows machine, after preserving the existing `.env`, database, and uploads, run `npm ci` and then `npm run verify:local`. Configure provider credentials only in the private `.env`; do not place secrets in the release archive.
