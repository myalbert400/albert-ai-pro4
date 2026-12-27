const test=require('node:test');const assert=require('node:assert/strict');
const {hashToken,safeEqualHex,rateLimit}=require('../security');
test('token hashes are deterministic and do not expose raw token',()=>{const t='random-invitation-token';const h=hashToken(t);assert.equal(h.length,64);assert.notEqual(h,t);assert.equal(hashToken(t),h)});
test('constant-time hex comparator validates digest format',()=>{const h=hashToken('a');assert.equal(safeEqualHex(h,h),true);assert.equal(safeEqualHex(h,hashToken('b')),false);assert.equal(safeEqualHex(h,'bad'),false)});
test('rate limiter blocks requests beyond budget',()=>{const mw=rateLimit({windowMs:60000,max:1,key:()=> 'test'});let n=0;const res=()=>({headers:{},set(k,v){this.headers[k]=v;return this},status(c){this.code=c;return this},json(v){this.body=v;return this}});mw({},res(),()=>n++);const r=res();mw({},r,()=>n++);assert.equal(n,1);assert.equal(r.code,429)});
