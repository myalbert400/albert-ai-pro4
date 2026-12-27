'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const auth=fs.readFileSync('auth.js','utf8');
const portal=fs.readFileSync('public/portal.html','utf8');
const migration=fs.readFileSync('migrations/006_rc30_password_reset.sql','utf8');
test('password reset tokens are random, hashed, expiring and single-use',()=>{
 assert.match(auth,/request-password-reset/);
 assert.match(auth,/randomBytes\(32\)/);
 assert.match(auth,/security\.hashToken\(token\)/);
 assert.match(auth,/interval '30 minutes'/);
 assert.match(auth,/consumed_at IS NULL/);
 assert.match(migration,/password_reset_tokens/);
 assert.match(migration,/token_hash CHAR\(64\) NOT NULL UNIQUE/);
});
test('password reset updates the password and revokes all active sessions',()=>{
 assert.match(auth,/UPDATE users SET password_hash=\$1,updated_at=now\(\)/);
 assert.match(auth,/UPDATE auth_sessions SET revoked_at=now\(\) WHERE user_id=\$1 AND revoked_at IS NULL/);
 assert.match(auth,/password_reset_completed/);
});
test('password reset request response does not reveal whether an account exists',()=>{
 assert.match(auth,/If an active verified account matches that address, a password reset link has been sent/);
});
test('portal includes password reset request and token completion flows',()=>{
 assert.match(portal,/request-password-reset/);
 assert.match(portal,/passwordResetForm/);
 assert.match(portal,/resetToken/);
});
test('successful logins are recorded in the existing audit log',()=>{
 assert.match(auth,/login_succeeded/);
 assert.match(auth,/INSERT INTO audit_logs/);
});
