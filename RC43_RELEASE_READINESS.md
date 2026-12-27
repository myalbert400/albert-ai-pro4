# RC43 release readiness

RC43 is based on the retrieved RC42 archive. It contains one security hardening change: Google OAuth now checks the status of the linked workspace as well as the user before allowing sign-in. A regression test covers suspended/deleted workspace rejection.

The source-level suite has 35 passing tests. Syntax checks and the portal inline-script check passed. Dependency installation timed out, so no claim is made that the full dependency-backed suite or PPTX generation is passing. Google OAuth still needs a real configured deployment to verify end-to-end. Video generation is not integrated with a real provider. Tenant isolation, browser E2E, security review, backups, load, monitoring and rollback need staging verification.

Chapa and Telebirr remain paused and unchanged. Do not deploy RC43 as a public production SaaS release.
