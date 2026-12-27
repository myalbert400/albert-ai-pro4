# Albert AI Pro RC72 — one-command server deployment

Built from RC71. No application feature changes.

- `docker-compose.yml` rewritten: Caddy reverse proxy publishes 80/443; app and database are not published; all integration settings (TRUST_PROXY, APP_BASE_URL, Resend, Google, Replicate, legacy vault) are passed through; no PGSSLMODE requirement for the bundled database.
- `deploy.sh`: installs nothing itself, but prompts for the Gemini key and owner credentials, generates SESSION_SECRET and POSTGRES_PASSWORD, writes the Caddyfile (self-signed TLS for a bare IP, Let's Encrypt for a domain), starts the stack and creates the owner once.
- `backup.sh`: PostgreSQL dump and app data archive, keeps the last 14.
- `DEPLOY_SERVER.md` (Amharic) step-by-step guide. `tests/deploy_config.test.js` added.

## Validation status
Shell syntax, YAML parsing and unit tests pass. Docker was not available here, so `docker compose up`, Caddy certificate issuance and the live login flow are untested. Not production-certified.

Chapa and Telebirr payment work remains paused.
