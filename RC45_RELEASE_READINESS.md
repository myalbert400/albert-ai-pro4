# RC45 release readiness

RC45 introduces tenant- and user-scoped conversation APIs and a tenant-scoped dashboard summary. Conversation read/update/delete operations include tenant ID and owner user ID in SQL predicates. The files endpoint exposes metadata only and scopes results to the current tenant/user. The legacy shared-vault gate from RC44 remains in place.

Not yet implemented: actual private file upload/download/delete against `user_files` and tenant-specific storage; AI chat history persistence wired into the assistant; Google OAuth live verification; real video-provider integration; complete browser E2E; production DB integration and independent security testing. PPTX generation must still be run with dependencies installed and the generated file opened in PowerPoint/LibreOffice.

Run `npm ci`, `npm run verify:local`, `npm test`, and `npm run test:pptx` in a network-enabled clean environment. Then run migrations and tenant-isolation tests against staging. Chapa and Telebirr remain paused and unchanged. RC45 is a development candidate, not production-ready.
