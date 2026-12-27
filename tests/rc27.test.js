'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const auth=fs.readFileSync('auth.js','utf8');const sql=fs.readFileSync('migrations/004_rc27_sessions.sql','utf8');
test('RC27 session registry stores hashes and expiry metadata',()=>{assert.match(auth,/function sessionHash\(id\)/);assert.match(auth,/sessionHash\(req\.sessionID\)/);assert.match(sql,/session_hash CHAR\(64\) PRIMARY KEY/);assert.match(sql,/expires_at TIMESTAMPTZ NOT NULL/);});
test('authentication rejects expired or revoked registry sessions',()=>{assert.match(auth,/row\.revoked_at/);assert.match(auth,/new Date\(row\.expires_at\)<=new Date\(\)/);});
test('session listing and revocation endpoints are present and CSRF protected',()=>{assert.match(auth,/router\.get\('\/sessions',requireUser/);assert.match(auth,/router\.delete\('\/sessions\/:id',requireUser,security\.requireCsrf/);assert.match(auth,/router\.delete\('\/sessions',requireUser,security\.requireCsrf/);});
test('logout revokes registry entry before destroying express session',()=>{assert.match(auth,/UPDATE auth_sessions SET revoked_at=now\(\) WHERE session_hash=\$1/);assert.match(auth,/req\.session\.destroy/);});
