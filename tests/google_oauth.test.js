const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const auth=fs.readFileSync(require.resolve('../auth'),'utf8');
const portal=fs.readFileSync(require.resolve('../public/portal.html'),'utf8');
const migration=fs.readFileSync(require.resolve('../migrations/007_google_oauth.sql'),'utf8');
test('Google OAuth uses state, nonce and PKCE S256',()=>{
 for(const marker of ['state','nonce','code_challenge_method:\'S256\'','code_verifier'])assert.ok(auth.includes(marker),`missing ${marker}`);
});
test('Google OAuth validates audience, issuer, expiry and verified email',()=>{
 for(const marker of ['claims.aud!==cfg.clientId','issuer.includes(claims.iss)','Number(claims.exp)*1000<=Date.now()','claims.email_verified===true||claims.email_verified===\'true\''])assert.ok(auth.includes(marker),`missing ${marker}`);
});
test('Google identities are uniquely linked and portal offers Google sign-in',()=>{
 assert.match(migration,/ADD COLUMN IF NOT EXISTS google_sub/);
 assert.match(migration,/UNIQUE INDEX.*users_google_sub_unique/);
 assert.match(portal,/href="\/api\/auth\/google"/);
});
test('OAuth configuration requires client id, secret and HTTPS callback',()=>{
 assert.match(auth,/GOOGLE_CLIENT_ID/);assert.match(auth,/GOOGLE_CLIENT_SECRET/);assert.match(auth,/GOOGLE_REDIRECT_URI/);assert.match(auth,/u\.protocol!=='https:'/);
});

test('Google account linking rejects ambiguous or conflicting email matches',()=>{
 assert.match(auth,/emailMatches\.length>1/);
 assert.match(auth,/bySub&&byEmail&&bySub\.id!==byEmail\.id/);
});

test('Google sign-in refuses suspended or deleted workspaces',()=>{
 assert.match(auth,/t\.status AS tenant_status/);
 assert.match(auth,/found\.tenant_status!=='active'/);
});
