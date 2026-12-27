'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','public','portal.html'),'utf8');
test('creator credit is included in login and workspace shell',()=>{assert.match(html,/Created by/);assert.match(html,/Birhanu G\/yohannis/);assert.match(html,/ብርሀኑ ገ\/ዮሀንስ/);assert.match(html,/creator-credit/) });
