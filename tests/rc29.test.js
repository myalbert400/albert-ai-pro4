'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const auth=fs.readFileSync('auth.js','utf8');
const portal=fs.readFileSync('public/portal.html','utf8');
const migration=fs.readFileSync('migrations/005_rc29_email_verification.sql','utf8');
test('email verification stays available and open sign-ups remain unverified',()=>{
 assert.match(auth,/status\) VALUES\(\$1,\$2,\$3,\$4,'pending'\)/);
 assert.match(auth,/email_verified_at/);
 assert.match(fs.readFileSync('accounts.js','utf8'),/SELECT id,\$2,\$3,\$4,'active' FROM t/);
});
test('verification tokens are random, hashed, single-use and expire',()=>{
 assert.match(auth,/randomBytes\(32\)/);
 assert.match(auth,/security\.hashToken\(token\)/);
 assert.match(auth,/interval \\'30 minutes\\'/);
 assert.match(auth,/DELETE FROM email_verification_tokens WHERE user_id=\$1/);
 assert.match(migration,/token_hash CHAR\(64\) NOT NULL UNIQUE/);
});
test('verification routes and browser deep-link flow exist',()=>{
 assert.match(auth,/router\.post\('\/verify-email'/);
 assert.match(auth,/router\.post\('\/resend-verification'/);
 assert.match(portal,/\/api\/auth\/verify-email/);
 assert.match(portal,/account\/register/);
});
test('email delivery requires external provider configuration',()=>{
 assert.match(auth,/RESEND_API_KEY/);
 assert.match(auth,/EMAIL_FROM/);
 assert.match(auth,/APP_BASE_URL/);
});
