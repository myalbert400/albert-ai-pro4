const test = require('node:test');
const assert = require('node:assert/strict');
const { usageMeter } = require('../usage-meter');

function run(rowCount, statusCode) {
  const calls = [], out = { next: false };
  const pool = { query: async (sql) => { calls.push(sql); return { rowCount, rows: rowCount ? [{ id: 1 }] : [] }; } };
  let finish;
  const res = { statusCode, on: (_, f) => { finish = f; }, status(c) { out.status = c; return this; }, json() {} };
  const req = { session: { user: { id: 'u', tenant_id: 't' } } };
  return usageMeter(pool)(req, res, () => { out.next = true; }).then(() => { if (finish) finish(); return { out, calls }; });
}

test('blocks when the monthly limit is reached', async () => {
  const { out } = await run(0, 200);
  assert.equal(out.status, 429);
  assert.equal(out.next, false);
});
test('keeps successful requests and releases failed ones', async () => {
  assert.equal((await run(1, 200)).calls.length, 1);
  assert.match((await run(1, 500)).calls[1], /^DELETE/);
});
