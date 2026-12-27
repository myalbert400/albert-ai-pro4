const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const server=fs.readFileSync(require.resolve('../server'),'utf8');
const portal=fs.readFileSync(require.resolve('../public/portal.html'),'utf8');
test('workspace summary is scoped by tenant and user',()=>{
 assert.match(server,/FROM usage_events WHERE tenant_id=\$1 AND user_id=\$2/);
 assert.match(server,/FROM user_files WHERE tenant_id=\$1 AND user_id=\$2/);
 assert.match(server,/FROM conversations WHERE tenant_id=\$1 AND user_id=\$2/);
});
test('conversation read, update and delete require tenant and owner identity',()=>{
 assert.match(server,/WHERE id=\$1 AND tenant_id=\$2 AND user_id=\$3/);
 assert.match(server,/WHERE id=\$3 AND tenant_id=\$4 AND user_id=\$5/);
 assert.match(server,/DELETE FROM conversations WHERE id=\$1 AND tenant_id=\$2 AND user_id=\$3/);
});
test('conversation writes validate payload size and message count',()=>{
 assert.match(server,/messages\.length>500/);
 assert.match(server,/serialized\.length>2_000_000/);
});
test('workspace files endpoint exposes metadata only and is owner scoped',()=>{
 assert.match(server,/SELECT id,original_name,mime_type,byte_size,category,created_at FROM user_files WHERE tenant_id=\$1 AND user_id=\$2/);
});
test('portal dashboard loads workspace metrics from tenant scoped API',()=>{
 assert.match(portal,/fetch\('\/api\/workspace\/summary'/);
 assert.match(portal,/loadWorkspaceSummary\(\)/);
});
