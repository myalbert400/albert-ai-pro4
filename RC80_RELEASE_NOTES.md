# Albert AI Pro 4.0.1-rc.80 — Owner authority hardening

- Authenticated requests now refresh role, user status, and tenant status from PostgreSQL so demotions and suspensions take effect immediately rather than waiting for session expiry.
- Inactive or suspended accounts/tenants have their active session revoked on the next authenticated request.
- Added owner-only audit history API, scoped to the owner's tenant and protected from intermediary caching.
- Admin aggregate usage response now explicitly disables caching.
- Added regression tests for role refresh and owner-only audit access.

Validation status: dependency installation timed out in the build environment. JavaScript syntax and dependency-free regression tests are run separately; live PostgreSQL and browser integration remain unverified.
Payment integrations remain paused and unchanged.
