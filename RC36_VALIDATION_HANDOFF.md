# Albert AI Pro 4.0.0-rc.36 — validation handoff

## Source inspected
User-supplied `albert-ai-pro-4.0.0-rc35-visual.zip`. The RC36 tag is a documentation/metadata handoff only; application behavior was not changed in this pass.

## Checks executed in this environment
- `npm run check`: PASS
- `npm test`: PASS — 25 tests, 0 failures
- `npm run smoke`: PASS (`RC15 source smoke check passed`)

## Confirmed implementation boundaries
- The app contains email/password auth, email verification/reset, PostgreSQL sessions, session revocation, tenant-scoped memory, and tenant-scoped admin user/usage queries.
- Legacy AI Studio APIs still use the shared legacy vault and are restricted to owner/admin when SaaS mode is enabled.
- `/api/export` implements DOCX, XLSX, and CSV. It does not implement PPTX. Slides mode is an outline-writing mode.
- No Google OAuth routes, video-generation provider integration, or image-to-video implementation were found in the inspected source.

## Not verified
No live PostgreSQL, Resend, Gemini, browser E2E, Google OAuth, video provider, PPTX export, load, backup/restore, or penetration test was performed. The existing RC35 browser-verification note reports that Chromium navigation was blocked in its prior environment.

## Payment status
Chapa and Telebirr remain paused and untouched.

## Next engineering work
1. Migrate legacy files/conversations to tenant-owned records and add cross-tenant isolation integration tests.
2. Implement and test real PPTX export.
3. Add Google OAuth only after OAuth client credentials and redirect domains are available.
4. Add video/image-to-video only after selecting provider(s) and securing API credentials.
5. Run full staging browser tests and independent security review before public launch.

## RC37 engineering update (2026-12-16)
- Added actual downloadable PPTX export using JSZip-generated OOXML.
- Added PowerPoint to the AI Studio export selector.
- Added regression tests for package structure, slide boundaries, XML escaping, and endpoint/UI wiring.
- Verified a generated PPTX by opening/converting it with LibreOffice headless.
- See `RC37_RELEASE_NOTES.md` for remaining verification limits.
