# Albert AI Pro 4.0.0-rc.44

## Security changes
- Added a fail-closed tenant gate around the legacy shared-vault API surface in SaaS mode. Access requires an explicit `LEGACY_VAULT_TENANT_ID` assignment and an authenticated administrator in that exact tenant.
- The legacy vault remains disabled for all SaaS tenants by default until tenant-scoped storage is implemented.
- Reduced public SaaS health output to service status only; it no longer exposes shared-vault counts or API-key configuration state.
- Added regression tests for the tenant gate and the public health response.

## Compatibility and operations
- Added `LEGACY_VAULT_TENANT_ID` to `.env.saas.example`; leave it blank to keep the legacy shared vault disabled.
- Chapa and Telebirr integrations remain untouched and paused.
