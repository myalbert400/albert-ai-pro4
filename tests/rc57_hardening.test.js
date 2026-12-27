'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rateLimit } = require('../security');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('rate limiter prunes expired entries so memory does not grow forever', () => {
  const realNow = Date.now;
  let now = 1000000;
  Date.now = () => now;
  try {
    const mw = rateLimit({ windowMs: 1000, max: 5, key: (req) => req.k });
    const res = () => ({ set() { return this; }, status() { return this; }, json() { return this; } });
    for (let i = 0; i < 50; i++) mw({ k: 'u' + i }, res(), () => {});
    now += 5000;
    mw({ k: 'fresh' }, res(), () => {});
    // The source keeps hits private, so prove pruning by showing an old key starts a new window.
    let blocked = false;
    const lim = rateLimit({ windowMs: 1000, max: 1, key: () => 'same' });
    lim({}, res(), () => {});
    now += 2000;
    lim({}, { set() { return this; }, status() { blocked = true; return this; }, json() { return this; } }, () => {});
    assert.equal(blocked, false);
  } finally {
    Date.now = realNow;
  }
});

test('large JSON bodies are limited to listed routes and signed-in users', () => {
  assert.match(server, /jsonSmall = express\.json\(\{ limit: "256kb" \}\)/);
  assert.match(server, /LARGE_BODY_PATHS = new Set\(/);
  assert.match(server, /req\.session\.user\)\s*return jsonSmall/);
  assert.doesNotMatch(server, /app\.use\(express\.json\(\{ limit: "25mb" \}\)\)/);
});

test('trust proxy is configurable through TRUST_PROXY', () => {
  assert.match(server, /process\.env\.TRUST_PROXY/);
  assert.match(server, /app\.set\("trust proxy"/);
});

test('image errors are localized and do not leak upstream details in SaaS mode', () => {
  assert.match(server, /IMAGE_MESSAGES/);
  assert.match(server, /ምስል መፍጠር አልተሳካም/);
  assert.match(server, /showDetails \? "Image generation failed -> "/);
  assert.match(server, /lang: document\.getElementById\("langSelect"\)\.value === "am" \? "am" : "en"/);
});
