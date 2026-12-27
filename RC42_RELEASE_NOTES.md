# Albert AI Pro 4.0.0 RC42

## Implemented
- Added Google OAuth authorization-code flow with state, nonce, and PKCE S256.
- Verifies Google ID tokens against Google's tokeninfo endpoint and checks audience, issuer, expiry, nonce, and verified email.
- Supports linking a verified Google identity to an existing active verified account; refuses conflicting identity/email mappings.
- Creates a workspace and verified user for a new Google identity, then rotates the session ID and registers the server-side session.
- Added a Google sign-in link to the portal and environment configuration examples.
- Added migration `007_google_oauth.sql` for a unique Google subject identifier.

## Required deployment setup
Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`. Register the exact callback URI `${APP_BASE_URL}/api/auth/google/callback` in Google Cloud Console. Apply database migrations before enabling sign-in.

## Verification limits
Source-level syntax and regression tests can validate the flow wiring, but a real Google sign-in requires valid Google OAuth credentials, a public HTTPS deployment, and a configured PostgreSQL database. No live OAuth success is claimed by this archive.

Chapa and Telebirr payment code/configuration remain untouched and paused.
RC42 is a development candidate, not a production-ready release.
