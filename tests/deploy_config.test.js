const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
const deploy = fs.readFileSync(path.join(root, 'deploy.sh'), 'utf8');

test('compose passes proxy, base URL and optional integration settings to the app', () => {
  for (const key of ['TRUST_PROXY', 'APP_BASE_URL', 'RESEND_API_KEY', 'EMAIL_FROM', 'GOOGLE_CLIENT_ID', 'GOOGLE_REDIRECT_URI', 'REPLICATE_API_TOKEN', 'LEGACY_VAULT_TENANT_ID']) {
    assert.match(compose, new RegExp(key + ':'), key);
  }
});
test('compose does not require TLS to the bundled database and does not publish app or database ports', () => {
  assert.doesNotMatch(compose, /PGSSLMODE/);
  assert.doesNotMatch(compose, /"3000:3000"|127\.0\.0\.1:3000/);
  assert.doesNotMatch(compose, /5432:5432/);
});
test('only the reverse proxy publishes ports 80 and 443', () => {
  assert.match(compose, /caddy:[\s\S]*ports: \["80:80", "443:443"\]/);
});
test('deploy script supports IP mode with internal TLS and domain mode, and creates the owner once', () => {
  assert.match(deploy, /tls internal/);
  assert.match(deploy, /\.owner_created/);
  assert.match(deploy, /openssl rand -hex 32/);
});
