# RC67 Readiness

Status: development build; not production-certified.

Implemented: provider adapter, tenant/user-owned prediction records, authenticated create/status routes, per-user rate limit, input validation, and mocked tests.

Required before use:
1. Configure a Replicate token and select a model that supports the documented input schema.
2. Apply migration `008_video_predictions.sql`.
3. Add the video UI and connect it to the workspace routes.
4. Run a controlled live generation and confirm output playback/download.
5. Run `npm ci`, `npm run verify:local`, `npm run test:pptx`, and `npm test` on Node.js 20+.
6. Perform tenant-isolation and security staging checks.

Image-to-video data URLs are limited to 180 KB; larger files need a secure object-storage upload flow before provider submission.

Chapa and Telebirr remain paused.
