# RC44 release readiness

RC44 adds a fail-closed boundary for the legacy shared vault. In SaaS mode, the shared-vault APIs are unavailable unless an operator deliberately assigns them to one dedicated tenant using `LEGACY_VAULT_TENANT_ID`; the tenant must also have an authenticated administrator. Public health output no longer discloses API-key configuration or shared-vault counts.

Validation completed: Node syntax checks; portal inline-script check; 37/37 source-level core tests. The full `npm test` suite is not green in this environment because the `jszip` package is missing from the local install. Installing dependencies timed out, so the PPTX generator has not been validated end-to-end. Do not describe this as a successful full-suite or PPTX test.

Still required before production: implement tenant-scoped storage instead of the temporary single-tenant compatibility gate; install dependencies in a network-enabled build; pass the full test and PPTX generation/open tests; verify Google OAuth against real Google Cloud credentials and the deployed database; integrate and test a real video provider; run tenant-isolation and browser E2E tests; perform independent security review, backup/restore, monitoring, load and rollback exercises.

Chapa and Telebirr remain paused and unchanged. RC44 is not production-certified.
