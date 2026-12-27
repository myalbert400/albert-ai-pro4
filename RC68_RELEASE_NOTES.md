# Albert AI Pro RC68 — Video Studio UI

- Added an authenticated Video Studio panel to the workspace portal.
- Supports text-to-video prompts and optional PNG/JPEG/WebP reference images (180 KB maximum).
- Uses the RC67 tenant/user-scoped video API, CSRF-aware request helper, and bounded status polling.
- Displays successful video output in an HTML5 player with an external open/download link.
- Added responsive styling and accessible status messaging.

## Configuration and limitations

The Replicate token, model slug, and optional model-specific image input field must be configured locally. The selected model must accept `prompt`; image-to-video requires its configured image field to match that model's input schema. This release does not implement video enhancement or guarantee a particular model's output, pricing, or availability.

## Verification

Portal markup and browser script are syntax-checked by the existing portal checker. API/provider tests remain mocked; live provider generation, database migration, Windows installation, and browser end-to-end testing must be performed in the deployment environment.
