const express=require('express');const security=require('./security');const session=require('express-session');const PgSession=require('connect-pg-simple')(session);const argon2=require('argon2');const {Pool}=require('pg');const {z}=require('zod');const crypto=require('node:crypto');
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='require'?{rejectUnauthorized:true}:undefined,max:10});const router=express.Router();const prod=process.env.NODE_ENV==='production';
const reg=z.object({email:z.string().email().max(320),password:z.string().min(12).max(128),name:z.string().trim().min(2).max(120)});const login=z.object({email:z.string().email().max(320),password:z.string().min(1).max(128)});
function sessionMiddleware(){
  if((!process.env.SESSION_SECRET||process.env.SESSION_SECRET.length<32)&&prod)
    throw Error('SESSION_SECRET must contain at least 32 characters');
  return function(req, res, next) {
    return session({
      name:'albert.sid',
      secret:process.env.SESSION_SECRET||'dev-only-change-this-secret-before-deployment',
      resave:false,
      saveUninitialized:false,
      proxy: true,
      store:new PgSession({pool,tableName:'user_sessions',createTableIfMissing:true,ttl:604800}),
      cookie:{
        httpOnly:true,
        secure:prod,
        sameSite:'lax',
        maxAge:604800000,
        path:'/'
      }
    })(req, res, next);
  }
}
const SESSION_TTL_MS=7*24*60*60*1000;
function sessionHash(id){return security.hashToken(id);}
async function registerSession(req,user){
 const expiresAt=new Date(Date.now()+SESSION_TTL_MS);
 await pool.query(`INSERT INTO auth_sessions(session_hash,user_id,user_agent,ip_address,expires_at,last_seen_at)
 VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(session_hash) DO UPDATE SET user_id=EXCLUDED.user_id,revoked_at=NULL,expires_at=EXCLUDED.expires_at,last_seen_at=now()`,
 [sessionHash(req.sessionID),user.id,String(req.get('user-agent')||'').slice(0,500),req.ip,expiresAt]);
}
function requireUser(req,res,next){
 if(!req.session?.user)return res.status(401).json({error:'Authentication required'});
 const userId=req.session.user.id;
 pool.query(`SELECT s.revoked_at,s.expires_at,u.id,u.tenant_id,u.email,u.display_name,u.role,u.status,t.status AS tenant_status
  FROM auth_sessions s JOIN users u ON u.id=s.user_id JOIN tenants t ON t.id=u.tenant_id
  WHERE s.session_hash=$1 AND s.user_id=$2`,[sessionHash(req.sessionID),userId])
 .then(async q=>{
  const row=q.rows[0];
  if(!row||row.revoked_at||new Date(row.expires_at)<=new Date()||row.status!=='active'||row.tenant_status!=='active'){
   if(row)await pool.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE session_hash=$1',[sessionHash(req.sessionID)]);
   req.session.destroy(()=>{});
   return res.status(401).json({error:'Session expired, revoked, or account inactive'});
  }
  // Refresh authorization attributes from PostgreSQL on every authenticated request.
  // A role downgrade or account suspension therefore takes effect immediately.
  req.session.user={id:row.id,tenant_id:row.tenant_id,email:row.email,display_name:row.display_name,role:row.role,status:row.status};
  await pool.query('UPDATE auth_sessions SET last_seen_at=now() WHERE session_hash=$1',[sessionHash(req.sessionID)]);
  next();
 })
 .catch(next);
}
function requireAdmin(req,res,next){if(!req.session?.user||!['owner','admin'].includes(req.session.user.role))return res.status(403).json({error:'Administrator access required'});next()}
function requireOwner(req,res,next){if(!req.session?.user||req.session.user.role!=='owner')return res.status(403).json({error:'Owner access required'});next()}
async function sendVerificationEmail(email,name,token){
 const key=process.env.RESEND_API_KEY,from=process.env.EMAIL_FROM,base=(process.env.APP_BASE_URL||'').replace(/\/$/,'');
 if(!key||!from||!base)throw new Error('Email verification is not configured (RESEND_API_KEY, EMAIL_FROM, APP_BASE_URL).');
 const link=base+'/?verify='+encodeURIComponent(token);
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from,to:[email],subject:'Verify your Albert AI account',html:`<p>Hello ${String(name).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))},</p><p>Verify your email address to activate your Albert AI account.</p><p><a href="${link}">Verify email address</a></p><p>This link expires in 30 minutes. If you did not create this account, ignore this message.</p>`})});
 if(!response.ok){const detail=await response.text().catch(()=> '');throw new Error('Email provider rejected the message: '+response.status+' '+detail.slice(0,300));}
}
async function createVerification(user){
 const token=crypto.randomBytes(32).toString('hex');
 await pool.query('DELETE FROM email_verification_tokens WHERE user_id=$1',[user.id]);
 await pool.query('INSERT INTO email_verification_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval \'30 minutes\')',[user.id,security.hashToken(token)]);
 try{await sendVerificationEmail(user.email,user.display_name,token);}catch(e){await pool.query('DELETE FROM email_verification_tokens WHERE user_id=$1',[user.id]);throw e;}
}

async function sendPasswordResetEmail(email,name,token){
 const key=process.env.RESEND_API_KEY,from=process.env.EMAIL_FROM,base=(process.env.APP_BASE_URL||'').replace(/\/$/,'');
 if(!key||!from||!base)throw new Error('Password reset email is not configured.');
 const safeName=String(name).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const link=base+'/portal?reset='+encodeURIComponent(token);
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from,to:[email],subject:'Reset your Albert AI password',html:`<p>Hello ${safeName},</p><p>We received a request to reset your Albert AI password.</p><p><a href="${link}">Reset password</a></p><p>This link expires in 30 minutes and can only be used once. If you did not request this, ignore this message.</p>`})});
 if(!response.ok){const detail=await response.text().catch(()=> '');throw new Error('Email provider rejected the message: '+response.status+' '+detail.slice(0,300));}
}
async function writeAudit(req,{tenantId=null,userId=null,action,targetType='user',targetId=null,details={}}){
 await pool.query('INSERT INTO audit_logs(tenant_id,actor_user_id,action,target_type,target_id,details,ip_address) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',[tenantId,userId,action,targetType,targetId,JSON.stringify(details),req.ip||null]);
}
function oauthConfig(){
 const clientId=String(process.env.GOOGLE_CLIENT_ID||'').trim(),clientSecret=String(process.env.GOOGLE_CLIENT_SECRET||'').trim(),redirectUri=String(process.env.GOOGLE_REDIRECT_URI||'').trim();
 if(!clientId||!clientSecret||!redirectUri)throw new Error('Google sign-in is not configured (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI).');
 let u;try{u=new URL(redirectUri)}catch{throw new Error('GOOGLE_REDIRECT_URI must be a valid HTTPS URL.')}if(u.protocol!=='https:'&&u.hostname!=='localhost')throw new Error('GOOGLE_REDIRECT_URI must use HTTPS.');
 return {clientId,clientSecret,redirectUri};
}
function b64url(buf){return Buffer.from(buf).toString('base64url')}
function saveSession(req){return new Promise((resolve,reject)=>req.session.save(e=>e?reject(e):resolve()));}
function regenerateSession(req){return new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));}
async function finishGoogleLogin(req,user){
 await pool.query('UPDATE users SET last_login_at=now() WHERE id=$1',[user.id]);
 await writeAudit(req,{tenantId:user.tenant_id,userId:user.id,action:'google_login_succeeded',targetId:user.id});
 await regenerateSession(req);req.session.user=user;req.session.cookie.maxAge=SESSION_TTL_MS;await saveSession(req);await registerSession(req,user);
}
router.get('/google',security.rateLimit({windowMs:15*60*1000,max:20}),async(req,res,next)=>{
 try{
  const cfg=oauthConfig(),state=b64url(crypto.randomBytes(32)),nonce=b64url(crypto.randomBytes(32)),verifier=b64url(crypto.randomBytes(48));
  req.session.googleOAuth={state,nonce,verifier,createdAt:Date.now()};await saveSession(req);
  const q=new URLSearchParams({client_id:cfg.clientId,redirect_uri:cfg.redirectUri,response_type:'code',scope:'openid email profile',state,nonce,code_challenge:b64url(crypto.createHash('sha256').update(verifier).digest()),code_challenge_method:'S256',prompt:'select_account'});
  res.redirect('https://accounts.google.com/o/oauth2/v2/auth?'+q.toString());
 }catch(e){next(e)}
});
router.get('/google/callback',security.rateLimit({windowMs:15*60*1000,max:30}),async(req,res,next)=>{
 const pending=req.session?.googleOAuth;delete req.session.googleOAuth;
 try{
  if(req.query.error) return res.redirect('/portal?google=error');
  if(!pending||Date.now()-pending.createdAt>10*60*1000||typeof req.query.state!=='string'||!security.safeEqualHex(crypto.createHash('sha256').update(String(req.query.state)).digest('hex'),crypto.createHash('sha256').update(pending.state).digest('hex')))return res.status(400).send('Invalid or expired Google sign-in state.');
  if(typeof req.query.code!=='string'||req.query.code.length>4096)return res.status(400).send('Missing or invalid Google authorization code.');
  const cfg=oauthConfig();
  const tokenResponse=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:req.query.code,client_id:cfg.clientId,client_secret:cfg.clientSecret,redirect_uri:cfg.redirectUri,grant_type:'authorization_code',code_verifier:pending.verifier}),signal:AbortSignal.timeout(10000)});
  if(!tokenResponse.ok)throw new Error('Google token exchange failed.');const tokens=await tokenResponse.json();if(!tokens.id_token)throw new Error('Google did not return an identity token.');
  const verifyResponse=await fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(tokens.id_token),{signal:AbortSignal.timeout(10000)});if(!verifyResponse.ok)throw new Error('Google identity token verification failed.');const claims=await verifyResponse.json();
  const issuer=['accounts.google.com','https://accounts.google.com'];
  if(claims.aud!==cfg.clientId||!issuer.includes(claims.iss)||Number(claims.exp)*1000<=Date.now()||claims.nonce!==pending.nonce||!(claims.email_verified===true||claims.email_verified==='true')||!claims.sub||!claims.email)throw new Error('Google identity claims are invalid or the email is not verified.');
  const email=String(claims.email).trim().toLowerCase(),name=String(claims.name||email.split('@')[0]).trim().slice(0,120)||'Google User';
  const c=await pool.connect();let user;
  try{
   await c.query('BEGIN');
   let q=await c.query('SELECT u.id,u.tenant_id,u.email,u.display_name,u.role,u.status,u.email_verified_at,u.google_sub,t.status AS tenant_status FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.google_sub=$1 OR lower(u.email)=lower($2) FOR UPDATE OF u,t',[String(claims.sub),email]);
   if(q.rowCount){const bySub=q.rows.find(x=>x.google_sub===String(claims.sub)),emailMatches=q.rows.filter(x=>x.email.toLowerCase()===email),byEmail=emailMatches[0];if(!bySub&&emailMatches.length>1)throw new Error('Multiple accounts use this email address; contact the workspace administrator before linking Google.');if(bySub&&byEmail&&bySub.id!==byEmail.id)throw new Error('This Google identity and email belong to different accounts.');const found=bySub||byEmail||q.rows[0];if(found.status!=='active'||found.tenant_status!=='active'||(found.google_sub!==String(claims.sub)&&!found.email_verified_at))throw new Error('An account with this email exists but is not active and verified.');if(found.google_sub&&found.google_sub!==String(claims.sub))throw new Error('This Google identity is already linked to another account.');await c.query('UPDATE users SET google_sub=$1,email_verified_at=COALESCE(email_verified_at,now()),updated_at=now() WHERE id=$2',[String(claims.sub),found.id]);user={id:found.id,tenant_id:found.tenant_id,email:found.email,display_name:found.display_name,role:found.role,status:found.status};}
   else{if(!(await registrationOpen()))throw new Error('Registration is disabled.');const t=await c.query("INSERT INTO tenants(name) VALUES($1) RETURNING id",[name+"'s Workspace"]);const randomPassword=crypto.randomBytes(48).toString('base64url');const hash=await argon2.hash(randomPassword,{type:argon2.argon2id,memoryCost:19456,timeCost:2,parallelism:1});const u=await c.query("INSERT INTO users(tenant_id,email,display_name,password_hash,status,email_verified_at,google_sub) VALUES($1,$2,$3,$4,'active',now(),$5) RETURNING id,tenant_id,email,display_name,role,status",[t.rows[0].id,email,name,hash,String(claims.sub)]);user=u.rows[0];}
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
  await finishGoogleLogin(req,user);res.redirect('/portal?google=success');
 }catch(e){console.error('Google sign-in failed:',e.message);res.redirect('/portal?google=error');}
});

// The owner's open/close switch (app_settings). Open until the owner closes it.
const registrationOpen=async()=>{try{const q=await pool.query("SELECT value FROM app_settings WHERE key='registration'");return q.rows[0]?.value!=='closed';}catch(e){if(e.code==='42P01')return true;throw e;}};
router.get('/options',async(req,res,next)=>{let open;try{open=await registrationOpen()}catch(e){return next(e)}const has=k=>Boolean(String(process.env[k]||'').trim());res.set('Cache-Control','no-store').json({registration:open,google:has('GOOGLE_CLIENT_ID')&&has('GOOGLE_CLIENT_SECRET')&&has('GOOGLE_REDIRECT_URI'),email:has('RESEND_API_KEY')&&has('EMAIL_FROM')&&has('APP_BASE_URL')});});
router.post('/register',async(req,res,next)=>String(process.env.ALLOW_REGISTRATION||'').trim()==='true'&&await registrationOpen().catch(()=>false)?next():res.status(403).json({error:'Registration is disabled.'}));
router.post('/register',security.rateLimit({windowMs:15*60*1000,max:5}),async(req,res,next)=>{
 const v=reg.safeParse(req.body);if(!v.success)return res.status(400).json({error:'Enter a valid name, email and password (12 characters minimum).'});
 const c=await pool.connect();let user;
 try{await c.query('BEGIN');const t=await c.query("INSERT INTO tenants(name) VALUES($1) RETURNING id",[v.data.name+"'s Workspace"]);const hash=await argon2.hash(v.data.password,{type:argon2.argon2id,memoryCost:19456,timeCost:2,parallelism:1});const u=await c.query("INSERT INTO users(tenant_id,email,display_name,password_hash,status) VALUES($1,$2,$3,$4,'pending') RETURNING id,email,display_name",[t.rows[0].id,v.data.email.toLowerCase(),v.data.name,hash]);user=u.rows[0];await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'Email is already registered'});return next(e)}finally{c.release()}
 try{await createVerification(user);res.status(202).json({verificationRequired:true,message:'Account created. Check your email for a verification link.'});}catch(e){next(e)}
});
router.post('/verify-email',security.rateLimit({windowMs:15*60*1000,max:20}),async(req,res,next)=>{
 const token=String(req.body?.token||'');if(!/^[a-f0-9]{64}$/i.test(token))return res.status(400).json({error:'Invalid or expired verification link'});
 try{const c=await pool.connect();try{await c.query('BEGIN');const q=await c.query('SELECT user_id FROM email_verification_tokens WHERE token_hash=$1 AND expires_at>now() FOR UPDATE',[security.hashToken(token)]);if(!q.rowCount){await c.query('ROLLBACK');return res.status(400).json({error:'Invalid or expired verification link'});}const uid=q.rows[0].user_id;await c.query('UPDATE users SET email_verified_at=now(),status=\'active\',updated_at=now() WHERE id=$1 AND status=\'pending\'',[uid]);await c.query('DELETE FROM email_verification_tokens WHERE user_id=$1',[uid]);await c.query('COMMIT');res.json({ok:true,message:'Email verified. You can now sign in.'});}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}catch(e){next(e)}
});
router.post('/resend-verification',security.rateLimit({windowMs:15*60*1000,max:5}),async(req,res,next)=>{
 const email=String(req.body?.email||'').trim().toLowerCase();if(!z.string().email().max(320).safeParse(email).success)return res.status(400).json({error:'Enter a valid email address'});
 try{const q=await pool.query("SELECT id,email,display_name FROM users WHERE lower(email)=lower($1) AND status='pending' AND email_verified_at IS NULL",[email]);if(q.rowCount)await createVerification(q.rows[0]);res.status(202).json({message:'If the account needs verification, a new link has been sent.'});}catch(e){next(e)}
});
router.post('/request-password-reset',security.rateLimit({windowMs:15*60*1000,max:5}),async(req,res,next)=>{
 const email=String(req.body?.email||'').trim().toLowerCase();
 if(!z.string().email().max(320).safeParse(email).success)return res.status(400).json({error:'Enter a valid email address'});
 try{
  const q=await pool.query("SELECT id,tenant_id,email,display_name FROM users WHERE lower(email)=lower($1) AND status='active' AND email_verified_at IS NOT NULL",[email]);
  if(q.rowCount){
   const user=q.rows[0],token=crypto.randomBytes(32).toString('hex');
   await pool.query('DELETE FROM password_reset_tokens WHERE user_id=$1',[user.id]);
   await pool.query("INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 minutes')",[user.id,security.hashToken(token)]);
   try{await sendPasswordResetEmail(user.email,user.display_name,token);await writeAudit(req,{tenantId:user.tenant_id,userId:user.id,action:'password_reset_requested',targetId:user.id});}
   catch(e){await pool.query('DELETE FROM password_reset_tokens WHERE user_id=$1',[user.id]);console.error('Password reset email delivery failed:',e.message);}
  }
  res.status(202).json({message:'If an active verified account matches that address, a password reset link has been sent.'});
 }catch(e){next(e)}
});
router.post('/reset-password',security.rateLimit({windowMs:15*60*1000,max:10}),async(req,res,next)=>{
 const token=String(req.body?.token||''),password=String(req.body?.password||'');
 if(!/^[a-f0-9]{64}$/i.test(token)||password.length<12||password.length>128)return res.status(400).json({error:'Use a valid reset link and a password between 12 and 128 characters.'});
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const q=await c.query("SELECT t.user_id,u.tenant_id FROM password_reset_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.expires_at>now() AND t.consumed_at IS NULL AND u.status='active' FOR UPDATE OF t,u",[security.hashToken(token)]);
  if(!q.rowCount){await c.query('ROLLBACK');return res.status(400).json({error:'Invalid or expired password reset link.'});}
  const {user_id:userId,tenant_id:tenantId}=q.rows[0];
  const passwordHash=await argon2.hash(password,{type:argon2.argon2id,memoryCost:19456,timeCost:2,parallelism:1});
  await c.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2',[passwordHash,userId]);
  await c.query('UPDATE password_reset_tokens SET consumed_at=now() WHERE user_id=$1',[userId]);
  await c.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[userId]);
  await c.query('INSERT INTO audit_logs(tenant_id,actor_user_id,action,target_type,target_id,details,ip_address) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',[tenantId,userId,'password_reset_completed','user',userId,JSON.stringify({sessionsRevoked:true}),req.ip||null]);
  await c.query('COMMIT');
  res.json({ok:true,message:'Password updated. Sign in again with your new password.'});
 }catch(e){await c.query('ROLLBACK').catch(()=>{});next(e)}finally{c.release()}
});
router.post('/login',security.rateLimit({windowMs:15*60*1000,max:10}),async(req,res,next)=>{const v=login.safeParse(req.body);if(!v.success)return res.status(400).json({error:'Invalid email or password'});try{const q=await pool.query('SELECT u.id,u.tenant_id,u.email,u.display_name,u.password_hash,u.role,u.status,u.email_verified_at,t.status tenant_status FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE lower(u.email)=lower($1)',[v.data.email]);const u=q.rows[0];if(!u||!(await argon2.verify(u.password_hash,v.data.password))||u.status!=='active'||u.tenant_status!=='active')return res.status(401).json({error:'Invalid email or password'});await pool.query('UPDATE users SET last_login_at=now() WHERE id=$1',[u.id]);await writeAudit(req,{tenantId:u.tenant_id,userId:u.id,action:'login_succeeded',targetId:u.id});delete u.password_hash;delete u.tenant_status;req.session.regenerate(e=>{if(e)return next(e);req.session.user=u;req.session.cookie.maxAge=SESSION_TTL_MS;req.session.save(async x=>{if(x)return next(x);try{await registerSession(req,u);res.json({user:u});}catch(err){req.session.destroy(()=>{});next(err);}})})}catch(e){next(e)}});
router.post('/logout',security.requireCsrf,(req,res,next)=>{const h=req.sessionID?sessionHash(req.sessionID):null;const done=()=>req.session.destroy(e=>{if(e)return next(e);res.clearCookie('albert.sid',{path:'/',sameSite:'lax',secure:prod});res.json({ok:true});});if(!h)return done();pool.query('UPDATE auth_sessions SET revoked_at=now() WHERE session_hash=$1',[h]).then(done).catch(next);});
router.get('/sessions',requireUser,async(req,res,next)=>{try{const q=await pool.query(`SELECT encode(digest(session_hash,'sha256'),'hex') AS id,user_agent,ip_address,created_at,last_seen_at,expires_at,(session_hash=$1) AS current FROM auth_sessions WHERE user_id=$2 AND revoked_at IS NULL AND expires_at>now() ORDER BY last_seen_at DESC`,[sessionHash(req.sessionID),req.session.user.id]);res.set('Cache-Control','no-store');res.json({sessions:q.rows});}catch(e){next(e);}});
router.delete('/sessions/:id',requireUser,security.requireCsrf,async(req,res,next)=>{try{const q=await pool.query(`UPDATE auth_sessions SET revoked_at=now() WHERE encode(digest(session_hash,'sha256'),'hex')=$1 AND user_id=$2 AND session_hash<>$3 AND revoked_at IS NULL RETURNING session_hash`,[req.params.id,req.session.user.id,sessionHash(req.sessionID)]);if(!q.rowCount)return res.status(404).json({error:'Session not found or cannot revoke current session'});res.json({ok:true});}catch(e){next(e);}});
router.delete('/sessions',requireUser,security.requireCsrf,async(req,res,next)=>{try{const q=await pool.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND session_hash<>$2 AND revoked_at IS NULL',[req.session.user.id,sessionHash(req.sessionID)]);res.json({ok:true,revoked:q.rowCount});}catch(e){next(e);}});
router.get('/me',requireUser,(req,res)=>res.json({user:req.session.user}));
module.exports={pool,router,sessionMiddleware,requireUser,requireAdmin,requireOwner};
