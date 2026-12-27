# Albert AI Pro 4.0.0-rc.45

## Changes
- Added tenant- and user-scoped workspace summary endpoint for monthly requests, private files, conversations, and plan.
- Added conversation list/create/read/update/delete APIs with tenant and owner predicates on every query.
- Added payload validation: maximum 500 message entries and 2 MB serialized conversation payload.
- Added a metadata-only private files listing endpoint scoped to the signed-in tenant and user.
- Connected portal dashboard metrics to the workspace summary endpoint.
- Kept all new workspace routes before the legacy shared-vault compatibility gate; legacy routes remain fail-closed by default.
- No payment integration changes; Chapa and Telebirr remain paused.

## Validation
Source-level regression tests are included. A live PostgreSQL integration test, browser E2E, and full dependency-backed test suite must still be run in a configured staging environment. RC45 is not production-certified.
