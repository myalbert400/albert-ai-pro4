'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const server=fs.readFileSync('server.js','utf8');
test('admin user listing is scoped to the signed-in workspace',()=>{
 assert.match(server,/FROM users u JOIN tenants t ON t\.id=u\.tenant_id WHERE u\.tenant_id=\$1 ORDER BY u\.created_at DESC LIMIT 200/);
});
test('admin user listing disables intermediary caching',()=>{
 assert.match(server,/res\.set\("Cache-Control", "no-store"\);\s*res\.json\(\{ users: q\.rows \}\)/);
});
test('admin usage metrics are scoped to the signed-in workspace',()=>{
 assert.match(server,/FROM usage_events WHERE tenant_id=\$1 AND created_at >= date_trunc\('month',now\(\)\)/);
});

test('vault routes require sign-in and unowned legacy records stay with one explicit tenant', () => {
  assert.match(server, /app\.use\("\/api", auth\.requireUser\)/);
  assert.match(server, /LEGACY_VAULT_TENANT_ID/);
  assert.match(server, /Boolean\(legacyTenant\) && user\.tenant_id === legacyTenant && user\.role === "owner"/);
});
test('public SaaS health response reports safe readiness booleans without exposing credentials or vault data',()=>{
 assert.match(server,/await auth\.pool\.query\("SELECT 1"\)/);
 assert.match(server,/databaseReady: true/);
 assert.match(server,/aiConfigured: Boolean\(activeKey\)/);
 assert.doesNotMatch(server,/json\(\{[^}]*GEMINI_API_KEY/);
});

test('server source keeps Amharic and emoji strings in valid UTF-8 text',()=>{
 assert.doesNotMatch(server,/á‹|áˆ|â—|âš|ðŸ/);
 assert.match(server,/ይህንን ፎቶ በዝርዝር/);
});

test('chat does not silently fall back from a failed authenticated workspace setup',()=>{
 assert.match(server,/workspaceAuthEnabled = healthData\.authEnabled === true/);
 assert.match(server,/Your sign-in session has expired/);
 assert.match(server,/Could not create a chat conversation/);
});
