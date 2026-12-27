'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const auth=fs.readFileSync('auth.js','utf8');
const server=fs.readFileSync('server.js','utf8');

test('authenticated requests refresh role and account status from PostgreSQL',()=>{
 assert.match(auth,/JOIN users u ON u\.id=s\.user_id JOIN tenants t ON t\.id=u\.tenant_id/);
 assert.match(auth,/req\.session\.user=\{id:row\.id,tenant_id:row\.tenant_id,email:row\.email,display_name:row\.display_name,role:row\.role,status:row\.status\}/);
 assert.match(auth,/row\.status!=='active'\|\|row\.tenant_status!=='active'/);
});

test('owner-only middleware rejects admins and members',()=>{
 assert.match(auth,/function requireOwner\(req,res,next\)\{if\(!req\.session\?\.user\|\|req\.session\.user\.role!=='owner'\)/);
 assert.match(auth,/requireOwner\};/);
});

test('audit history endpoint is owner-only, tenant-scoped, and not cacheable',()=>{
 assert.match(server,/app\.get\("\/api\/admin\/audit", auth\.requireUser, auth\.requireOwner/);
 assert.match(server,/WHERE a\.tenant_id=\$1 ORDER BY a\.created_at DESC LIMIT 200/);
 assert.match(server,/res\.set\("Cache-Control", "no-store"\);\s*res\.json\(\{ events: q\.rows \}\)/);
});
