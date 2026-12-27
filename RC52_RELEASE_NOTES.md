# Albert AI Pro 4.0.0-rc.52

## Changes
- Added authenticated `/api/workspace/assistant/ask` endpoint, scoped to the signed-in tenant and user.
- The main assistant UI now creates a workspace conversation on first text message, sends text prompts through the persistent endpoint, and loads saved messages when opened with `?conversation=<id>`.
- CSRF token is obtained from the existing authenticated token endpoint and attached to conversation creation and assistant requests.
- Existing `/api/ask` remains the fallback for photo prompts and sessions without workspace authentication.
- Added source regression tests for authorization, persistence, input limits, and UI wiring.

## Validation limits
Source-level tests do not prove live Gemini/PostgreSQL/browser behavior. Configure staging and verify authenticated chat, reload, CSRF, and cross-tenant isolation. RC52 is not production-certified.
