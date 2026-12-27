# Albert AI Pro 4.0.0 RC37

## Implemented in this release
- Added a server-side downloadable PowerPoint (`.pptx`) export endpoint.
- Added PowerPoint to the AI Studio export-format selector.
- Added OOXML presentation generation using the existing JSZip dependency.
- Content is split into slides at headings and at a bounded line count; bullets and basic Markdown headings are preserved as slide text.
- Added regression tests for generated package structure, text escaping, slide splitting, and API/UI wiring.

## Verification performed
- `node --check server.js`: PASS
- `node --check pptx-export.js`: PASS
- `npm test`: 28 tests, 0 failures (run with the available JSZip module path in this build environment).
- PowerPoint file opened/converted by LibreOffice headless to PDF: PASS.
- ZIP archive integrity: checked at packaging.

## Not certified / still outstanding
- No live Google OAuth configuration or sign-in test.
- No real video or image-to-video provider integration test; provider credentials and selected provider are not configured.
- No live PostgreSQL staging, browser E2E, cross-tenant penetration test, load test, or backup/restore test.
- Existing legacy file/conversation storage still requires full tenant-owned migration and isolation integration tests.
- Do not describe this RC as production-ready until staging and security verification are complete.

## Payment constraint
Chapa and Telebirr code/configuration remains untouched and paused.
