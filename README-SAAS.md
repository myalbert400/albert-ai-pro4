# Albert AI Pro 4.0.1 — RC73

## Runtime requirements
- Node.js 22 or newer (the package engine and Windows setup require Node 22+).
- PostgreSQL 14+ when SaaS mode is enabled.
- A Gemini API key for the AI assistant and image-generation features.
- Optional provider credentials for email, Google sign-in, and video generation.

## Local setup
1. Copy `.env.saas.example` to `.env` and configure the required values.
2. Set `GEMINI_API_KEY`. For SaaS mode also set `DATABASE_URL`, a unique `SESSION_SECRET` (at least 32 characters), `OWNER_EMAIL`, `OWNER_PASSWORD` (12+ characters), and `OWNER_NAME`.
3. Configure `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_BASE_URL` for email verification and password-reset delivery.
4. Run `npm ci`, then `npm run verify:local`.
5. In SaaS mode run `npm run db:migrate`, then `npm run db:owner` exactly once, and start with `npm start`.

Open `/` for AI Studio and `/portal` for the SaaS portal.

## Implemented source paths (not equivalent to production certification)
- Email/password registration and login with Argon2id password hashing.
- PostgreSQL-backed sessions, CSRF protection, session listing/revocation, email verification, and password reset flows.
- Tenant-scoped workspace assistant conversations, private file endpoints, and admin user/usage queries.
- Gemini-backed assistant and image-generation paths.
- Google OAuth sign-in at `/api/auth/google`; requires Google client credentials and the matching HTTPS callback URL. The flow uses state, nonce, PKCE, and token-claim checks.
- Replicate-backed text-to-video and image-to-video prediction/status paths. Requires `REPLICATE_API_TOKEN` and a compatible `REPLICATE_VIDEO_MODEL`; image input is limited to 180 KB in this integration.
- DOCX, XLSX, CSV, and a JSZip-backed PowerPoint `.pptx` export implementation are present. The actual JSZip-backed export test could not be run in this audit environment because dependencies were not installed; treat PPTX export as unverified until `npm ci` and `npm run test:pptx` pass.
- Responsive portal/AI Studio branding and English/Amharic UI text.

## Release blockers / limitations
- The legacy AI Studio file/conversation vault is shared JSON storage, not tenant-isolated. With `DATABASE_URL` configured, legacy `/api` routes are restricted by the compatibility tenant/admin gate. Leave `LEGACY_VAULT_TENANT_ID` blank for all-tenant isolation; do not assign it to a tenant containing untrusted or mutually isolated customers.
- Some older portal panels and legacy vault paths are not the same as the newer tenant-scoped workspace APIs; verify the exact user journey in a browser before launch.
- Email delivery depends on a configured Resend account and verified sender domain.
- Video generation depends on the configured Replicate model accepting the configured input field and image format/size.
- Live PostgreSQL staging, browser end-to-end, external provider, load, backup/restore, and independent penetration testing have not been certified.
- The `slides` AI mode may produce an outline; the separate `.pptx` export implementation still requires dependency-backed and office-application verification.

Do not launch publicly as a production SaaS until tenant-isolation decisions, staging, browser E2E, provider integration, backup/restore, and independent security testing are complete.

## Payments
Chapa and Telebirr implementation remains paused and untouched pending merchant/sandbox account readiness.

## Secrets
Never commit `.env`, API keys, OAuth credentials, database passwords, or payment credentials. Use protected environment variables or a secret manager.
