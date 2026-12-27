const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const portal=fs.readFileSync(require.resolve('../public/portal.html'),'utf8');
const server=fs.readFileSync(require.resolve('../server'),'utf8');
test('portal loads tenant-scoped recent conversations after sign-in',()=>{
 assert.match(portal,/loadConversations\(\)/);
 assert.match(portal,/fetch\('\/api\/workspace\/conversations'/);
 assert.match(server,/SELECT id,title,created_at,updated_at FROM conversations WHERE tenant_id=\$1 AND user_id=\$2/);
});
test('conversation titles, IDs and timestamps are escaped before rendering',()=>{
 assert.match(portal,/esc\(c\.title\|\|'Untitled conversation'\)/);
 assert.match(portal,/esc\(c\.updated_at\?/);
 assert.match(portal,/data-open-chat="'\+esc\(c\.id\)/);
});
test('conversation deletion requires confirmation and uses CSRF-aware API helper',()=>{
 assert.match(portal,/confirm\('Permanently delete this conversation\?'\)/);
 assert.match(portal,/apiRequest\('\/api\/workspace\/conversations\/'\+encodeURIComponent\(id\),\{method:'DELETE'\}\)/);
});
test('conversation panel supports refresh and assistant deep link',()=>{
 assert.match(portal,/id="refreshConversations"/);
 assert.match(portal,/location\.href='\/\?conversation='/);
});
test('conversation endpoints enforce tenant and user ownership for mutations',()=>{
 assert.match(server,/DELETE FROM conversations WHERE id=\$1 AND tenant_id=\$2 AND user_id=\$3/);
});
test('Video Studio exposes authenticated generation and bounded status polling',()=>{
 assert.match(portal,/id="videoStudio"/);
 assert.match(portal,/id="videoPrompt"/);
 assert.match(portal,/apiRequest\('\/api\/workspace\/video'/);
 assert.match(portal,/fetch\('\/api\/workspace\/video\/'\+encodeURIComponent\(id\)/);
 assert.match(portal,/attempt<90/);
 assert.match(portal,/180\*1024/);
 assert.match(portal,/document\.createElement\('video'\)/);
});
