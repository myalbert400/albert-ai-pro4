# Albert AI Pro 4.0.1-rc.83 — Release packaging repair

## Changes
- Restored the documented `.env.saas.example` and `.env.compose.example` templates to the release archive.
- Strengthened the source smoke check so both environment templates are required in future archives.
- Kept RC82 owner-only user lifecycle controls, tenant scoping, session revocation, and audit logging unchanged.
- Chapa and Telebirr remain paused and unchanged.

## Validation
- `npm run check`: passed.
- `npm run smoke`: passed after restoring the missing templates.
- `npm run test:core`: 101/101 passed.
- `npm run test:pptx`: blocked in this isolated environment because dependencies are not installed (`jszip` missing).
- Live PostgreSQL, Gemini, Google OAuth, Replicate, browser, and mobile tests remain unverified.
