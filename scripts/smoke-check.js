const fs=require('node:fs'),path=require('node:path');const root=path.join(__dirname,'..');
for(const f of ['server.js','auth.js','security.js','package.json','.env.saas.example','.env.compose.example','migrations/001_saas_core.sql','migrations/002_portal_features.sql','migrations/003_rc15_foundation.sql','migrations/007_google_oauth.sql','tests/google_oauth.test.js','public/portal.html'])if(!fs.existsSync(path.join(root,f)))throw Error('Missing '+f);
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');for(const x of ['/api/auth/csrf','/api/memory','user_memories'])if(!server.includes(x))throw Error('Missing feature '+x);
console.log('RC15 source smoke check passed');
