# Albert AI Pro 4.0.0-rc.67 — Video provider integration

## Added
- Optional Replicate API adapter for asynchronous text-to-video and image-to-video predictions.
- Authenticated workspace routes: `POST /api/workspace/video` and `GET /api/workspace/video/:id`.
- Prediction IDs are stored with tenant/user ownership; status lookups are scoped to the owning user and tenant.
- Per-user generation rate limit (3 create requests/minute).
- Image-to-video accepts PNG/JPEG/WebP data URLs up to 180 KB in this initial integration.
- Added four mocked provider tests covering configuration, text-to-video, image validation, and status lookup.

## Configuration
Set `REPLICATE_API_TOKEN`, `REPLICATE_VIDEO_MODEL` (owner/model), and `REPLICATE_VIDEO_IMAGE_FIELD` in `.env`. The model's actual API input schema must support `prompt` and, for image-to-video, the configured image field. Model availability, account access, pricing, and input field names vary by model. No provider credentials are included.

Apply migration `008_video_predictions.sql` before using the routes. Restart the server after configuration.

## Verification
- `node --check server.js`: PASS
- `node --check video-provider.js`: PASS
- `node --test tests/video_provider.test.js`: 4/4 PASS (mocked HTTP; no live provider call)

## Not certified
No live Replicate request, real video output, model-schema compatibility, production billing, Windows install, or browser UI integration was tested. The current release exposes authenticated API routes; the front-end video studio UI remains to be added. Do not advertise video generation as end-to-end ready until configured and tested with a chosen model.

Chapa and Telebirr payment implementation remains paused and untouched.
