# RC52 release readiness

RC52 is built from the available RC50 archive. It includes the authenticated assistant persistence endpoint and connects the embedded main UI to it for signed-in text conversations. Photo prompts and unauthenticated sessions continue to use the legacy `/api/ask` route.

Run `npm ci`, `npm run verify:local`, and `npm test` in a clean Node 20+ environment. Staging verification is still required for Gemini credentials, PostgreSQL migrations, CSRF/session behavior, conversation creation/reload, and cross-user/tenant isolation. Image prompt persistence, Google OAuth live test, durable encrypted object storage, malware scanning, quotas, PPTX round-trip, Windows installer, backup/restore, monitoring, and independent security review remain outstanding.

Chapa and Telebirr remain paused. RC52 is a development candidate, not production-ready.
