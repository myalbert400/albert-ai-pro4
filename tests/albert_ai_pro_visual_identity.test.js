const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const portal = fs.readFileSync('public/portal.html', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
test('portal uses supplied Albert AI Pro logo and spectrum theme', () => {
  assert.match(portal, /albert-ai-pro-logo\.jpg/);
  assert.match(portal, /ALBERT AI PRO — layered-spectrum identity/);
  for (const color of ['#19b86c', '#239cf2', '#e8c51a', '#ed2875', '#8b42ec']) assert.ok(portal.includes(color));
});
test('AI Studio uses same logo, product name and spectrum theme', () => {
  assert.match(server, /<title>Albert AI Pro — AI Studio<\/title>/);
  assert.match(server, /class="brand-logo" src="\/albert-ai-pro-logo\.jpg"/);
  assert.match(server, /ALBERT AI PRO — shared layered-spectrum visual system/);
  assert.match(server, /brandTitle: "Albert AI Pro"/);
  assert.match(server, /brandTitle: "አልበርት AI ፕሮ"/);
});
test('RC35 portal uses the layered-spectrum palette across dashboard surfaces', () => {
  for (const color of ['#19b86c', '#239cf2', '#e8c51a', '#ed2875', '#8b42ec']) assert.ok(portal.includes(color));
  assert.match(portal, /linear-gradient\(100deg,#159c59 0%,#187fd0 36%,#d7ad13 58%,#d52270 78%,#7838c8 100%\)/);
});
test('RC35 My Files navigation opens the existing Knowledge Base instead of a placeholder alert', () => {
  assert.match(portal, /\?focus=files/);
  assert.doesNotMatch(portal, /Your personal files are being connected in the next release/);
  assert.match(server, /id="knowledgeBasePanel"/);
  assert.match(server, /get\("focus"\) === "files"/);
});
test('RC76 login page has responsive product introduction beside the real auth form', () => {
  assert.match(portal, /class="authhero"/);
  assert.match(portal, /Think clearly\.<br><span>Create boldly\.<\/span>/);
  assert.match(portal, /authhero-features/);
  assert.match(portal, /@media\(max-width:700px\)/);
  assert.match(portal, /id="authForm"/);
  assert.match(portal, /id="googleSignIn"/);
});
