# Albert AI Pro 4.0.0-rc.57 Release Notes

## Changes
- JSON bodies are limited to 256 KB by default. The 25 MB limit applies only to photo/file/export routes and, in SaaS mode, only to signed-in users (checked before the body is parsed).
- New optional `TRUST_PROXY` setting so IP-based login rate limits work behind a reverse proxy.
- Rate limiter now removes expired entries.
- Image generation errors: SaaS users get a generic message; upstream details are logged on the server (single-owner mode still shows details).
- Image route accepts `lang` and returns Amharic errors; the UI's image status messages are localized (English/Amharic).
- Added `tests/rc57_hardening.test.js`.

## Not changed / still open
- Single-owner mode (no `DATABASE_URL`): `/api/image` still has no sign-in or rate limit. Do not expose it to the internet.
- Rate limiter is per-process and does not share state across multiple server instances.
- No per-tenant image quota.
- `public/portal.html` remains English-only.
