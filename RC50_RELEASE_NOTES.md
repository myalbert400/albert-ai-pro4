# Albert AI Pro 4.0.0-rc.50

## Changes
- Recreated the Recent conversations portal panel using the available RC46 source archive; the earlier RC49 ZIP was not present in the workspace, so no unverified RC49 changes are claimed.
- Lists the signed-in user's saved conversations with title and last-updated time.
- Adds refresh, assistant deep-link navigation, and confirmed deletion.
- Uses the existing tenant/user-scoped conversation endpoints; deletion uses the CSRF-aware API helper.
- Escapes conversation titles, IDs, and timestamps before rendering.
- Updates package version metadata and adds focused UI regression tests.
- Chapa and Telebirr remain unchanged and paused.

## Validation limits
Static checks and source regression tests do not prove live browser or database behavior. The assistant must be verified to consume `?conversation=` in staging. RC50 is not production-certified.
