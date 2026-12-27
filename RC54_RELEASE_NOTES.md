# Albert AI Pro 4.0.0-rc.54 Release Notes

## Changes
- Pinned `@google/genai` to 3.8.0 (the version already resolved in `package-lock.json`) instead of `latest`, so installs are reproducible and a new SDK release cannot break the build.
- Version bumped to 4.0.0-rc.54 in `package.json` and `package-lock.json`.

## Validation
- `npm run check` passes. 60 of 61 source-level tests pass in a sandbox without `node_modules`; `tests/pptx_export.test.js` needs `jszip`, so run `npm ci` first and re-run `npm test`.
- No live Gemini, PostgreSQL, Google OAuth, browser, or Windows test was performed. Not production-ready.
