# Albert AI Pro 4.0.0-rc.53 Release Notes

## Changes
- Hardened the authenticated persistent assistant endpoint by allowlisting supported assistant modes. Unknown mode values safely fall back to `chat`.
- Added explicit length limits for custom style, owner name, and owner bio inputs.
- Bounded each persisted conversation-history text entry before model submission, while retaining only the latest ten eligible turns as model context.
- Added source-level regression tests for mode allowlisting, preference limits, and history truncation.

## Scope and limitations
- This release builds on the verified RC52 archive.
- No live Gemini API, PostgreSQL, Google OAuth, browser UI, Windows installer, or production deployment test was performed.
- Image prompts still use the legacy `/api/ask` route and are not persisted by the workspace assistant endpoint.
