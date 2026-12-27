# Albert AI Pro 4.0.0-rc.55 Release Notes

## Changes
- `/api/workspace/assistant/ask` now accepts an optional `imageDataUrl` (photo analysis). The image is validated (`image/*` base64 data URL), limited to about 8 MB of base64, and sent to the model for that turn only.
- Image bytes are never stored in the conversation; the saved user message is prefixed with `[Photo]`.
- The main UI now sends photo prompts through the persistent workspace endpoint when the user is signed in, so they are tenant-scoped, CSRF-protected and saved. In SaaS mode the legacy `/api/ask` route is admin-gated, so this also fixes photo analysis for regular users.
- `/api/ask` remains the fallback for sessions without workspace authentication. Image *generation* (`/api/image`) is unchanged.
- Added regression tests for photo validation, size limit, non-persistence of image bytes, and UI routing.

## Validation limits
Source-level only. Verify photo analysis, reload and CSRF behavior in staging with live Gemini and PostgreSQL. Not production-certified.
