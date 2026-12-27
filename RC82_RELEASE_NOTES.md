# Albert AI Pro 4.0.1-rc.82 — Owner-controlled user lifecycle API

## Changes
- Added an owner-only endpoint to update a workspace member's role (`admin` or `member`) and/or status (`active` or `suspended`).
- Admins and members cannot call the mutation endpoint; existing user and usage views remain read-only for admins.
- Mutations are scoped to the current tenant and lock the target row during the transaction.
- Owner accounts and the current owner's own account are protected from modification through member management.
- Suspending a user revokes that user's active authentication sessions.
- Added Owner-only portal controls for role changes and activate/suspend actions, with confirmation and CSRF-protected requests.
- Every successful change is written to the tenant audit log in the same database transaction.
- Chapa and Telebirr remain paused and unchanged.

## Validation
- `npm run check`: passed.
- `npm run smoke`: passed.
- Full core regression suite: 101/101 passed, including owner authority, audit UI, and lifecycle controls.
- Full suite, PPTX dependency/export test, and live PostgreSQL/browser tests have not yet been rerun in this environment.

## Remaining work
- Owner UI controls for lifecycle actions and confirmation flows.
- Invite/create user workflow and owner audit filters/export.
- Live database integration tests, full AI/provider verification, creative studio enhancements, PPTX export validation, mobile/browser QA, and production security certification.
