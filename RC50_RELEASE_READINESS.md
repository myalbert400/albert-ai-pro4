# RC50 release readiness

RC50 is built from the available RC46 archive and recreates the conversation management panel described for RC48/RC49. The RC49 ZIP itself was not available, so this build does not claim to include unverified intervening changes. The existing server-side conversation list and delete endpoints are tenant/user scoped.

Run `npm ci`, `npm run verify:local`, and `npm test` in a clean Node 20+ environment. In staging, verify conversation listing, opening via `?conversation=`, deletion, CSRF handling, and cross-tenant isolation. Actual assistant deep-link loading, live PostgreSQL integration, persistent encrypted object storage, malware scanning, quotas, Google OAuth, real video provider, PPTX round-trip, Windows installer, backup/restore, monitoring, and independent security review remain outstanding.

Chapa and Telebirr remain paused and unchanged. RC50 is a development candidate, not production-ready.
