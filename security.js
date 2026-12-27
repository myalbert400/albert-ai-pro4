'use strict';
const crypto=require('node:crypto');
function sameOrigin(req,res,next){
 const origin=req.get('origin'); if(!origin)return next();
 try{const u=new URL(origin); if(!['http:','https:'].includes(u.protocol)||u.host.toLowerCase()!==String(req.get('host')||'').toLowerCase())return res.status(403).json({error:'Cross-origin request blocked'}); next();}
 catch{return res.status(403).json({error:'Invalid origin'});}
}
function issueCsrf(req,res){if(!req.session.csrfToken)req.session.csrfToken=crypto.randomBytes(32).toString('hex');res.set('Cache-Control','no-store');res.json({csrfToken:req.session.csrfToken});}
function requireCsrf(req,res,next){const a=Buffer.from(String(req.get('x-csrf-token')||''));const b=Buffer.from(String(req.session?.csrfToken||''));if(!a.length||a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(403).json({error:'CSRF validation failed'});next();}
function rateLimit({windowMs=60000,max=60,key=req=>req.ip}={}){const hits=new Map();let lastSweep=Date.now();return(req,res,next)=>{const now=Date.now(),k=String(key(req));if(now-lastSweep>=windowMs){lastSweep=now;for(const[hk,hv]of hits){if(hv.until<=now)hits.delete(hk);}}let v=hits.get(k);if(!v||v.until<=now)v={count:0,until:now+windowMs};v.count++;hits.set(k,v);if(v.count>max){res.set('Retry-After',String(Math.ceil((v.until-now)/1000)));return res.status(429).json({error:'Too many requests'});}next();};}
function hashToken(token){return crypto.createHash('sha256').update(String(token)).digest('hex');}
function safeEqualHex(a,b){if(!/^[a-f0-9]{64}$/i.test(String(a))||!/^[a-f0-9]{64}$/i.test(String(b)))return false;return crypto.timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));}
module.exports={sameOrigin,issueCsrf,requireCsrf,rateLimit,hashToken,safeEqualHex};
