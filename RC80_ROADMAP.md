# Albert AI Pro — Full Platform Upgrade Roadmap

Target direction approved: Full AI Platform / Owner ultimate authority / Premium futuristic design.

## Non-negotiable boundaries
- Preserve existing user data, uploads, database migrations, and private `.env` during upgrades.
- Never include secrets, `.env`, `node_modules`, `data`, or user uploads in a release archive.
- Owner remains the only principal with ultimate workspace authority. Admin capabilities must be explicitly limited and audited.
- Chapa and Telebirr remain paused; do not add payment code or require merchant credentials in this release stream.
- Do not mark a provider-backed feature complete until it passes an end-to-end test against its real provider.

## Phase 0 — Baseline and security foundation (in progress)
- Inspect the exact RC79 source and release notes.
- Keep the app's existing auth, tenant isolation, conversations, file storage, and provider integrations intact.
- Refresh authorization role/status from PostgreSQL on authenticated requests so demotion and suspension take effect promptly.
- Provide owner-only access to tenant audit history.
- Re-run syntax, smoke, and regression tests; record dependency and live-service limitations.

## Phase 1 — Owner and Admin Control Center
- Owner-only user lifecycle: invite/create, activate, suspend, restore, and remove users with confirmation.
- Explicit role matrix: Owner (ultimate control), Admin (limited operational tasks), Member (workspace use).
- Prevent admin self-promotion, owner demotion, and owner deletion through all APIs.
- Owner audit log UI, filters, export, and security event alerts.
- Usage and provider cost views with tenant/user filters and configurable limits.
- Backup/restore status and database health indicators.

## Phase 2 — Reliable AI Brain and Agents
- Repair and verify the persistent chat flow against live PostgreSQL and Gemini.
- Model routing with configured model first, tested fallback models, timeouts, and clear user-facing errors.
- Tool/agent permissions, approval gates for external or destructive actions, and execution history.
- Web research with citations, structured file reasoning, and user-controlled memory.
- Amharic and English quality tests; preserve conversation history and user privacy.

## Phase 3 — Creative Studio
- Image generation, editing, enhancement, background/object editing, and upscaling.
- Video text-to-video and image-to-video with job status, retries, provider limits, and downloadable outputs.
- Provider capability checks, cost visibility, content validation, and graceful failure handling.

## Phase 4 — Office and File Intelligence
- Reliable PDF, DOCX, XLSX, PPTX extraction and export.
- Full slide authoring and editable PPTX export, not only outlines.
- Charts, templates, document conversion, file classification, search, and per-user storage controls.
- Malware/file-type validation, archive limits, private download authorization, and retention controls.

## Phase 5 — Premium product experience
- Responsive premium workspace with consistent navigation and accessible controls.
- Chat, files, image, video, office, memory, and account areas integrated into one workspace.
- Loading, empty, error, and success states for every major action.
- Mobile browser QA and desktop browser QA.

## Phase 6 — Release and production certification
- Full dependency install from lockfile; complete automated suite including PPTX export.
- Live PostgreSQL migrations, backup/restore drill, auth and role-boundary integration tests.
- Real Gemini/image/video provider tests with cost limits.
- Browser end-to-end tests, HTTPS, secure headers, rate limits, load tests, and independent security review.
- Deploy only after all release gates pass.

## RC80 implementation status
- Completed: database-backed session authorization refresh; inactive/suspended account and tenant session revocation; owner-only tenant audit API; no-store cache headers for admin usage; regression tests.
- Verified: `npm run check`, `npm run smoke`, and `npm run test:core` (96 tests passed).
- Blocked: `npm run test:pptx` because `jszip` was unavailable after `npm ci` timed out in this environment.
- Not verified: live PostgreSQL, live AI providers, browser end-to-end, deployment, and production security.


## RC81 implementation status
- Added Owner-only Security Audit panel to the portal; Admin and Member roles do not receive the navigation entry or panel.
- Restored missing deployment environment templates in the release archive.
- Added UI regression coverage.
- Full product roadmap remains in progress; this release does not claim completion of provider-backed creative features or production certification.
