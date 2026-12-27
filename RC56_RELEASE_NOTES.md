# Albert AI Pro 4.0.0-rc.56 Release Notes

## Changes
- Added authenticated `POST /api/workspace/assistant/image` for image generation. It requires a signed-in user, is covered by the `/api` CSRF middleware, and is rate limited to 10 requests per minute per user.
- The main UI now uses this endpoint when the user is signed in. In SaaS mode the legacy `/api/image` route is admin-gated, so regular users could not generate images before.
- Image generation logic is shared (`handleImageGeneration`); `/api/image` remains the fallback for sessions without workspace authentication.
- Reference images are now validated (`image/*` base64 data URL, about 8 MB limit) and `sourceLabel` is capped at 40 characters. An invalid reference image returns 400 instead of silently falling back to text-only.
- Generated images are returned to the browser only and are not persisted.
- Added regression tests for the route, rate limit, validation and UI routing.

## Validation limits
Source-level only. Verify image generation, CSRF and rate limiting in staging with live Gemini. Not production-certified.
