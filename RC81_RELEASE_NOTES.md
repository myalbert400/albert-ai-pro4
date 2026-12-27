# Albert AI Pro 4.0.1-rc.81 — Owner Control Center foundation

## Changes
- Retained RC80 database-backed authorization refresh and session revocation behavior.
- Retained owner-only, tenant-scoped audit history API with `Cache-Control: no-store`.
- Added an Owner-only Security Audit panel to the portal dashboard. The navigation entry and panel are hidden for admins and members, and the browser only requests audit history for an owner session.
- Added UI regression coverage for Owner-only visibility and audit API usage.
- Restored `.env.compose.example` and `.env.saas.example` configuration templates that were accidentally omitted from the RC80 archive.
- Chapa and Telebirr remain paused and unchanged.

## Validation
- `node --check server.js`: passed.
- `node --check auth.js`: passed.
- `node scripts/check-portal.js`: passed.
- `node scripts/smoke-check.js`: passed.
- Owner authorization and UI regression tests: 4/4 passed.
- Full test discovery: 97 passed, 1 blocked because `jszip` could not be installed in this build environment.
- Live PostgreSQL, Gemini, image/video providers, and browser end-to-end remain unverified.

## Release safety
- Do not overwrite the existing `.env`, `data`, `uploads`, or PostgreSQL database when installing this release.
- Install dependencies from `package-lock.json` before running the full suite. The PPTX export test must pass before production deployment.
