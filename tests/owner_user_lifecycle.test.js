const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');

test('member lifecycle mutation is owner-only, not admin-accessible', () => {
  assert.match(server, /app\.patch\("\/api\/admin\/users\/:id",\s*auth\.requireUser,\s*auth\.requireOwner/);
});

test('member lifecycle validates roles and statuses and blocks self/owner changes', () => {
  assert.match(server, /\["admin",\s*"member"\]\.includes\(role\)/);
  assert.match(server, /\["active",\s*"suspended"\]\.includes\(status\)/);
  assert.match(server, /targetId === req\.session\.user\.id/);
  assert.match(server, /current\.rows\[0\]\.role === "owner"/);
});

test('member lifecycle is tenant-scoped, revokes suspended sessions, and audits in transaction', () => {
  assert.match(server, /WHERE id=\$1 AND tenant_id=\$2 FOR UPDATE/);
  assert.match(server, /UPDATE auth_sessions SET revoked_at=COALESCE\(revoked_at,now\(\)\) WHERE user_id=\$1/);
  assert.match(server, /INSERT INTO audit_logs\(tenant_id,actor_user_id,action,target_type,target_id,details,ip_address\)/);
  assert.match(server, /await client\.query\("COMMIT"\)/);
});

test('portal exposes user lifecycle controls only in owner sessions and submits through CSRF helper', () => {
  const portal = fs.readFileSync(require.resolve('../public/portal.html'), 'utf8');
  assert.match(portal, /const owner=currentUser&&currentUser\.role==='owner'/);
  assert.match(portal, /data-save-user/);
  assert.match(portal, /apiRequest\('\/api\/admin\/users\/'\+encodeURIComponent\(id\),\{method:'PATCH'/);
});
