'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('public/portal.html','utf8');
test('owner audit controls are hidden from non-owners and call the owner-only API',()=>{
 assert.match(html,/id="ownerAuditNav" class="hidden"/);
 assert.match(html,/id="ownerAuditSection" class="card hidden"/);
 assert.match(html,/const isOwner=u\.role==='owner'/);
 assert.match(html,/if\(!el\|\|!currentUser\|\|currentUser\.role!=='owner'\)return/);
 assert.match(html,/fetch\('\/api\/admin\/audit',[\s\S]*?cache:'no-store'/);
});
