# Albert AI Pro 4.0.1 — RC73 deployment notes

This is a release-readiness candidate, **not production-certified**.

## Prerequisites and configuration
Node.js 22+ for local setup; Docker Compose v2 for the bundled server deployment; PostgreSQL 14+ if using an external SaaS database; a Gemini API key; and a TLS reverse proxy for public deployments. Copy `.env.saas.example` to `.env` for direct setup or use `.env.compose.example` with Docker Compose. Set a unique `SESSION_SECRET` (32+ characters), owner credentials, and the required provider credentials. Never commit `.env`.

## Local install and initialize
```sh
npm ci
npm run verify:local
npm run db:migrate
npm run db:owner
npm start
```

Run the owner bootstrap exactly once. For Docker deployment, configure `.env` from `.env.compose.example` and run `./deploy.sh`; the container image uses Node.js 22. Validate secure-cookie/trusted-proxy behavior for the actual hosting topology. Do not treat local tests as a substitute for staging verification.

## Important release limitations
The legacy AI Studio vault is not tenant-isolated. With `DATABASE_URL` configured, legacy `/api` routes fail closed unless `LEGACY_VAULT_TENANT_ID` is explicitly set to one dedicated tenant UUID; only admins in that tenant can access the shared vault. Leave it blank for all-tenant isolation. This is a temporary compatibility gate, not tenant-specific storage.

Google OAuth is implemented but requires valid Google Cloud client credentials and an exact HTTPS callback URL. Video and image-to-video routes are integrated with Replicate but require a compatible configured model and API token. The initial image reference limit is 180 KB. The PowerPoint export route/generator exists, but the JSZip-backed generation test and opening output in PowerPoint/LibreOffice were not verified in this audit because dependency installation timed out. DOCX, XLSX, and CSV export paths are present. Live PostgreSQL staging, browser E2E, provider, load, backup/restore, and independent penetration testing remain outstanding. Do not launch publicly until these are complete.

Chapa and Telebirr remain paused and unchanged.
