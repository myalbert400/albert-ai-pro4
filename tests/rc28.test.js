'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const portal = fs.readFileSync('public/portal.html', 'utf8');
test('portal obtains a CSRF token and sends it with protected requests', () => {
  assert.match(portal, /\/api\/auth\/csrf/);
  assert.match(portal, /X-CSRF-Token/);
  assert.match(portal, /apiRequest\('\/api\/auth\/logout'/);
});
test('portal provides active-device listing and session revocation controls', () => {
  assert.match(portal, /\/api\/auth\/sessions/);
  assert.match(portal, /function loadSessions\(/);
  assert.match(portal, /function revokeSession\(/);
  assert.match(portal, /function revokeOtherSessions\(/);
  assert.match(portal, /THIS DEVICE/);
});
