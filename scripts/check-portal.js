const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','public','portal.html'),'utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if(!scripts.length)throw new Error('No inline portal script found');
for(const [i,m] of scripts.entries())new vm.Script(m[1],{filename:`portal-inline-${i+1}.js`});
console.log(`Portal inline JavaScript syntax passed (${scripts.length} script block(s)).`);
