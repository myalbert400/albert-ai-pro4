# Albert AI Pro 4.0.0 RC41

## Changes
- Hardened the PowerPoint OOXML package structure by adding explicit slide-master, blank-layout, theme, and relationship parts.
- Added Amharic (`am-ET`) language metadata to slide text runs and retained XML escaping.
- Added dependency-free structural regression tests for the PPTX package wiring.
- Added `pptx-export.js` to the JavaScript syntax-check command.

## Verification
- `npm run verify:local` is the available local verification command.
- Full PPTX generation/opening is still not certified in this environment because dependencies could not be installed (`npm ci` timed out and JSZip is unavailable). Run `npm ci`, `npm run test:pptx`, then open the resulting sample in LibreOffice or Microsoft PowerPoint before production use.

## Unchanged / paused
- Chapa and Telebirr payment code/configuration are untouched and remain paused.
- No claim is made that Google OAuth, a production video provider, browser E2E, PostgreSQL staging, or independent security review are complete.

## Release decision
Development handoff only; not production-ready.
- Integration smoke: a two-slide Amharic sample passed ZIP/XML structure checks and opened/converted successfully in LibreOffice using a temporary ZIP harness. This does not certify the installed JSZip dependency path.
