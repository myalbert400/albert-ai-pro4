const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const start = src.indexOf('function canSee(');
const code = src.slice(start, src.indexOf('const storage', start));

function load() {
  const ctx = {
    process: { env: { DATABASE_URL: 'x', LEGACY_VAULT_TENANT_ID: 't1' } },
    knowledgeBase: [{ id: 'a', ownerId: 'u1' }, { id: 'b', ownerId: 'u2' }, { id: 'old' }],
    analysisFiles: [],
  };
  vm.runInNewContext(code, ctx);
  return ctx;
}
const req = (id, tenant, role) => ({ session: { user: { id, tenant_id: tenant, role } } });
const ids = (v) => Array.from(v.knowledge, (x) => x.id);

test('each user sees only their own books; old records stay with the owner', () => {
  const c = load();
  assert.deepEqual(ids(c.vaultFor(req('u1', 't1', 'owner'))), ['a', 'old']);
  assert.deepEqual(ids(c.vaultFor(req('u2', 't2', 'owner'))), ['b']);
  assert.deepEqual(ids(c.vaultFor({ session: {} })), []);
});

test('prompt builder never reads the shared lists directly', () => {
  const a = src.indexOf('function buildSystemInstruction(');
  const body = src.slice(a, src.indexOf('\n}\n', a));
  assert.doesNotMatch(body, /\bknowledgeBase\b|\banalysisFiles\b/);
});
