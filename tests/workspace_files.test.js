const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const server=fs.readFileSync(require.resolve('../server'),'utf8');
test('private file upload requires authenticated user and bounded in-memory upload',()=>{
 assert.match(server,/privateFileUpload = multer\(\{storage:multer\.memoryStorage\(\),limits:\{fileSize:MAX_FILE_BYTES,files:1\}\}\)/);
 assert.match(server,/app\.post\("\/api\/workspace\/files", auth\.requireUser/);
 assert.match(server,/35 MB limit/);
});
test('private file storage path is tenant and user partitioned with random file id',()=>{
 assert.match(server,/path\.join\(tenant,user,fileId\)/);
 assert.match(server,/randomUUID\(\)/);
 assert.match(server,/mode:0o600/);
});
test('private file download and deletion both enforce tenant and owner predicates',()=>{
 assert.match(server,/WHERE id=\$1 AND tenant_id=\$2 AND user_id=\$3/);
 assert.match(server,/DELETE FROM user_files WHERE id=\$1 AND tenant_id=\$2 AND user_id=\$3/);
});
test('private file download guards resolved paths and sends no-store and nosniff headers',()=>{
 assert.match(server,/target\.startsWith\(root\+path\.sep\)/);
 assert.match(server,/X-Content-Type-Options","nosniff/);
 assert.match(server,/Cache-Control","no-store/);
});
test('legacy shared vault remains behind tenant gate',()=>{
 assert.match(server,/LEGACY_VAULT_TENANT_ID/);
});
