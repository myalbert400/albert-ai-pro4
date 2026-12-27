# Albert AI Pro 4.0.0 RC42 — Release readiness

## RC42 changes
- Implemented Google OAuth authorization-code sign-in with per-session state and nonce plus PKCE S256.
- Exchanges authorization codes server-side and verifies Google ID-token claims using Google's tokeninfo endpoint: audience, issuer, expiry, nonce, and verified email.
- Links a Google identity only to an active, already email-verified account; rejects conflicting Google/email identities and ambiguous duplicate email matches.
- New Google identities receive a separate workspace, a random unusable local password hash, an email-verified active account, an audit event, and a rotated server-side session.
- Added portal sign-in link, OAuth environment variables, SQL migration 007, and regression tests.

## Verified locally
- `npm run verify:local`: PASS.
- JavaScript syntax checks: PASS, including inline portal script.
- Source smoke check: PASS.
- Core regression suite: 34 tests, 34 passed, 0 failed.
- ZIP archive integrity: checked at packaging.

## Not verified / required before production
- Live Google OAuth cannot be tested without a configured Google Cloud OAuth client, matching public HTTPS callback, and deployed PostgreSQL database.
- Apply migration `007_google_oauth.sql` before enabling Google sign-in.
- Full dependency-backed `npm test` / JSZip PPTX test remains blocked because JSZip is not installed in this environment; do not treat source-only PPTX tests as actual export certification.
- Browser E2E, tenant-isolation staging, email delivery, real video provider, independent security review, load tests, backup/restore, TLS/proxy, monitoring, and rollback remain outstanding.

Chapa and Telebirr payment code/configuration remain paused and untouched. RC42 is a development candidate, not production-ready.
