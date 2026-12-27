# Albert AI Pro 4.0.0 RC40 — Release readiness

## What this package is
RC40 is an honest documentation/version handoff based on the supplied RC39 source. It does not add or claim new production features. It corrects stale RC35/RC36 documentation that contradicted the RC37+ PowerPoint route and records the remaining verification blockers.

## Source-level features present
- Email/password auth, Argon2id hashing, PostgreSQL sessions, CSRF controls, email verification and password reset flows.
- Tenant-scoped private memory and tenant-scoped admin user/usage queries.
- Existing AI Studio chat, file handling, image-generation, DOCX/XLSX/CSV export paths.
- `/api/export` has a `pptx` branch; the UI export selector includes `.pptx`; `pptx-export.js` creates an OOXML ZIP package through JSZip.
- English and Amharic UI text and responsive product branding.

## Verification available from this environment
- `npm run check`: previously passed in RC39.
- `npm run smoke`: previously passed in RC39.
- `npm run test:core`: previously passed in RC39 (26 tests, 0 failures).
- RC40 version/documentation consistency and archive integrity are checked during packaging.

## Not verified / must be completed before production
1. Install dependencies with `npm ci` in a network-enabled clean environment.
2. Run `npm run test:pptx`; inspect generated `.pptx` with LibreOffice or Microsoft PowerPoint, including Amharic text, multiple slides, long lines, and special characters.
3. Run full `npm test` after dependency installation.
4. Run browser E2E on desktop and Android-sized viewports.
5. Run PostgreSQL staging migrations and test registration, login, email verification, password reset, sessions, and tenant isolation with two separate tenants.
6. Complete Google OAuth only if required; implement and test a real video provider before advertising those capabilities.
7. Perform independent security review, rate-limit/distributed deployment review, backup/restore drill, load test, and production observability checks.
8. Validate TLS proxy, secure cookies, secret management, email sender/domain, and operational rollback.

## Explicitly paused
Chapa and Telebirr payment code/configuration is intentionally left untouched and paused.

## Release decision
**Not production-ready.** RC40 is suitable as a development handoff for further verification only. Do not advertise Google OAuth, video generation, complete tenant-isolated file storage, or certified PPTX export as finished.
