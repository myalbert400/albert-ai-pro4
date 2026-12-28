'use strict';
// Registration with owner approval, password-reset requests, plans and user management.
const path = require('node:path');
const fsp = require('node:fs/promises');
const express = require('express');
const argon2 = require('argon2');
const security = require('./security');

const PLANS = ['free', 'pro', 'team', 'enterprise'];
const hashPassword = (p) => argon2.hash(p, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
const goodPassword = (p) => typeof p === 'string' && p.length >= 12 && p.length <= 128;
const cleanEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 320);

module.exports = function accounts(app, auth, vault) {
  const tenantRoot = path.resolve(vault.root, 'tenant-files');
  const unlink = (file) => fsp.unlink(file).catch((e) => { if (e.code !== 'ENOENT') console.error('File delete failed:', e.message); });
  const unlinkStored = (key) => {
    const target = path.resolve(tenantRoot, key);
    return target.startsWith(tenantRoot + path.sep) ? unlink(target) : null;
  };
  // Removes matching knowledge-base and analysis files from the list and the disk.
  const removeVault = async (match) => {
    let count = 0;
    for (const list of vault.lists()) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (!match(list[i])) continue;
        const [item] = list.splice(i, 1);
        if (item.storedPath) await unlink(item.storedPath);
        count++;
      }
    }
    if (count) await vault.save();
    return count;
  };
  const db = auth.pool;
  let ready;
  const ensure = () => ready || (ready = db.query(`CREATE TABLE IF NOT EXISTS account_requests(
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind VARCHAR(16) NOT NULL,
    plan VARCHAR(24), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(user_id,kind));
    CREATE TABLE IF NOT EXISTS app_settings(key VARCHAR(40) PRIMARY KEY, value VARCHAR(500) NOT NULL);
    CREATE TABLE IF NOT EXISTS user_blocks(user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, feature VARCHAR(16) NOT NULL, PRIMARY KEY(user_id,feature));
    CREATE TABLE IF NOT EXISTS owner_log(id SERIAL PRIMARY KEY, action VARCHAR(24) NOT NULL, target VARCHAR(320) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS user_notices(id SERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, body VARCHAR(300) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS support_reports(id SERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, body VARCHAR(2000) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS partner_approvals(user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE)`)
    .catch((e) => { ready = null; throw e; }));
  const run = (fn) => (req, res, next) => ensure().then(() => fn(req, res)).catch(next);
  const limit = security.rateLimit({ windowMs: 15 * 60 * 1000, max: 5 });
  const addRequest = async (userId, kind, plan) => {
    await db.query('DELETE FROM account_requests WHERE user_id::text=$1::text AND kind=$2', [userId, kind]);
    await db.query('INSERT INTO account_requests(user_id,kind,plan) VALUES($1,$2,$3)', [userId, kind, plan]);
  };

  app.get('/theme.css', (req, res) => res.sendFile(path.join(__dirname, 'public', 'theme.css')));
  const settings = async () => Object.fromEntries((await db.query('SELECT key,value FROM app_settings')).rows.map((r) => [r.key, r.value]));
  // Per-user feature blocks, checked before the usage meter counts the request.
  const blocked = async (id, feature) => (await db.query('SELECT 1 FROM user_blocks WHERE user_id=$1 AND feature=$2', [id, feature])).rowCount > 0;
  app.post(['/api/image', '/api/workspace/assistant/image'], auth.requireUser, (req, res, next) => ensure()
    .then(() => blocked(req.session.user.id, 'image'))
    .then((yes) => yes ? res.status(403).json({ error: 'ፎቶ መፍጠር ለመለያዎ ተዘግቷል።' }) : next()).catch(next));
  app.post(['/api/ask', '/api/workspace/assistant/ask'], auth.requireUser, (req, res, next) => {
    if (!req.body || req.body.webSearch !== true) return next();
    ensure().then(() => blocked(req.session.user.id, 'search'))
      .then((yes) => { if (yes) req.body.webSearch = false; next(); }).catch(next);
  });

  app.get('/account', (req, res) => res.sendFile(path.join(__dirname, 'public', 'account.html')));

  // Public routes (under /api/auth, so no CSRF token is needed before signing in).
  const pub = express.Router();
  pub.post('/register', limit, run(async (req, res) => {
    if ((await settings()).registration === 'closed') return res.status(403).json({ error: 'ምዝገባ ለጊዜው ተዘግቷል።' });
    const name = String(req.body.name || '').trim().slice(0, 120), email = cleanEmail(req.body.email);
    if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || !goodPassword(req.body.password))
      return res.status(400).json({ error: 'ስም፣ ትክክለኛ ኢሜይል እና ቢያንስ 12 ፊደል የይለፍ ቃል ያስገቡ።' });
    try {
      await db.query(`WITH t AS (INSERT INTO tenants(name) VALUES($1) RETURNING id)
        INSERT INTO users(tenant_id,email,display_name,password_hash,status) SELECT id,$2,$3,$4,'active' FROM t`,
        [(name + ' Workspace').slice(0, 120), email, name, await hashPassword(req.body.password)]);
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'ይህ ኢሜይል ቀድሞ ተመዝግቧል።' });
      throw e;
    }
    res.json({ message: 'ተመዝግበዋል። አሁን መግባት ይችላሉ።' });
  }));
  pub.post('/forgot', limit, run(async (req, res) => {
    const q = await db.query('SELECT id FROM users WHERE lower(email)=$1', [cleanEmail(req.body.email)]);
    if (q.rowCount) await addRequest(q.rows[0].id, 'password', null);
    res.json({ message: 'ኢሜይሉ ከተመዘገበ ጥያቄዎ ለአስተዳዳሪው ደርሷል።' });
  }));
  app.use('/api/auth/account', pub);

  // Signed-in routes. The server's CSRF check covers every POST below.
  app.get('/api/platform/me', auth.requireUser, run(async (req, res) => {
    const q = await db.query('SELECT u.display_name AS name,u.role,t.plan FROM users u JOIN tenants t ON t.id::text=u.tenant_id::text WHERE u.id=$1', [req.session.user.id]);
    res.json(q.rows[0]);
  }));
  app.get('/api/platform/settings', auth.requireUser, run(async (req, res) => {
    const s = await settings();
    res.set('Cache-Control', 'no-store').json({ announcement: s.announcement || '', registration: s.registration || 'open' });
  }));
  // The owner sees what is waiting; other users see the answers to their requests.
  app.get('/api/platform/notifications', auth.requireUser, run(async (req, res) => {
    const me = req.session.user.id;
    const owner = (await db.query("SELECT 1 FROM users WHERE id=$1 AND role='owner'", [me])).rowCount > 0;
    let items;
    if (owner) {
      const q = await db.query(`SELECT email, 'register' AS kind, NULL AS plan, created_at AS at FROM users WHERE status='pending'
        UNION ALL SELECT u.email, r.kind, r.plan, r.created_at FROM account_requests r JOIN users u ON u.id::text=r.user_id::text
        UNION ALL SELECT u.email, 'report', NULL, p.created_at FROM support_reports p JOIN users u ON u.id::text=p.user_id::text WHERE p.created_at::timestamptz>now()-interval '7 days'
        ORDER BY at DESC LIMIT 50`);
      const label = { register: 'አዲስ ምዝገባ', plan: 'የዕቅድ ጥያቄ', password: 'የይለፍ ቃል ጥያቄ', partner: 'የፍቅረኛ ሚና ፍቃድ ጥያቄ', report: 'የችግር ሪፖርት' };
      items = q.rows.map((r) => ({ text: label[r.kind] + (r.plan ? ' (' + r.plan + ')' : '') + '፦ ' + r.email, at: r.at }));
    } else {
      const q = await db.query('SELECT body AS text, created_at AS at FROM user_notices WHERE user_id=$1 ORDER BY id DESC LIMIT 30', [me]);
      items = q.rows;
    }
    res.set('Cache-Control', 'no-store').json({ items });
  }));
  app.post('/api/platform/upgrade', auth.requireUser, run(async (req, res) => {
    if (!PLANS.includes(req.body.plan)) return res.status(400).json({ error: 'Invalid plan' });
    await addRequest(req.session.user.id, 'plan', req.body.plan);
    res.json({ message: 'የዕቅድ ለውጥ ጥያቄዎ ተልኳል።' });
  }));

  app.post('/api/platform/partner-request', auth.requireUser, run(async (req, res) => {
    await addRequest(req.session.user.id, 'partner', null);
    res.json({ message: 'ጥያቄዎ ተልኳል። አስተዳዳሪው ዕድሜዎን ሲያረጋግጥ ይፈቀዳል።' });
  }));

  const ownerOnly = run.bind(null);
  const requireOwner = (req, res, next) => db.query("SELECT 1 FROM users WHERE id=$1 AND role='owner' AND status='active'", [req.session.user.id])
    .then((q) => q.rowCount ? next() : res.status(403).json({ error: 'Owner access required' })).catch(next);

  app.get('/api/platform/users', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const q = await db.query(`SELECT u.id,u.display_name AS name,u.email,u.role,u.status,t.plan,u.created_at,u.last_login_at,
      (SELECT count(*)::int FROM usage_events e WHERE e.user_id::text=u.id::text AND e.created_at::timestamptz>=date_trunc('month',now())) AS used,
      (SELECT plan FROM account_requests r WHERE r.user_id::text=u.id::text AND r.kind='plan') AS wants,
      EXISTS(SELECT 1 FROM account_requests r WHERE r.user_id::text=u.id::text AND r.kind='password') AS forgot,
      EXISTS(SELECT 1 FROM account_requests r WHERE r.user_id::text=u.id::text AND r.kind='partner') AS "wantsPartner",
      EXISTS(SELECT 1 FROM partner_approvals a WHERE a.user_id::text=u.id::text) AS partner,
      ARRAY(SELECT feature FROM user_blocks b WHERE b.user_id::text=u.id::text)::text[] AS blocks,
      EXISTS(SELECT 1 FROM auth_sessions s WHERE s.user_id::text=u.id::text AND s.revoked_at IS NULL AND s.expires_at::timestamptz>now() AND s.last_seen_at::timestamptz>now()-interval '3 minutes') AS online
      FROM users u JOIN tenants t ON t.id::text=u.tenant_id::text ORDER BY u.created_at DESC LIMIT 500`);
    res.set('Cache-Control', 'no-store').json({ users: q.rows });
  }));

  app.post('/api/platform/users/:id', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const id = String(req.params.id), { action, plan, password } = req.body;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'Invalid user' });
    const found = await db.query('SELECT tenant_id,role,email FROM users WHERE id=$1', [id]);
    if (!found.rowCount) return res.status(404).json({ error: 'User not found' });
    const { tenant_id: tenant, role, email } = found.rows[0];
    if (role === 'owner' && action !== 'plan') return res.status(400).json({ error: 'የባለቤት መለያ እዚህ አይቀየርም።' });
    const signOut = () => db.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [id]);
    if (action === 'approve') {
      await db.query("UPDATE users SET status='active',email_verified_at=now(),updated_at=now() WHERE id=$1", [id]);
    } else if (action === 'suspend') {
      await db.query("UPDATE users SET status='suspended',updated_at=now() WHERE id=$1", [id]);
      await signOut();
    } else if (action === 'partner-allow' || action === 'partner-deny') {
      if (action === 'partner-allow') await db.query('INSERT INTO partner_approvals(user_id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
      else await db.query('DELETE FROM partner_approvals WHERE user_id=$1', [id]);
      await db.query("DELETE FROM account_requests WHERE user_id=$1 AND kind='partner'", [id]);
    } else if ((action === 'block' || action === 'unblock') && ['image', 'search'].includes(req.body.feature)) {
      await db.query(action === 'block' ? 'INSERT INTO user_blocks(user_id,feature) VALUES($1,$2) ON CONFLICT DO NOTHING'
        : 'DELETE FROM user_blocks WHERE user_id=$1 AND feature=$2', [id, req.body.feature]);
    } else if (action === 'reject' && ['plan', 'partner', 'password'].includes(req.body.kind)) {
      await db.query('DELETE FROM account_requests WHERE user_id=$1 AND kind=$2', [id, req.body.kind]);
    } else if (action === 'delete') {
      const owned = await db.query('SELECT storage_key FROM user_files WHERE user_id=$1', [id]);
      for (const f of owned.rows) await unlinkStored(f.storage_key);
      await removeVault((item) => item.ownerId === id);
      const members = await db.query('SELECT count(*)::int AS n FROM users WHERE tenant_id=$1', [tenant]);
      if (members.rows[0].n === 1) await db.query('DELETE FROM tenants WHERE id=$1', [tenant]);
      else await db.query('DELETE FROM users WHERE id=$1', [id]);
    } else if (action === 'plan' && PLANS.includes(plan)) {
      await db.query('UPDATE tenants SET plan=$1,updated_at=now() WHERE id=$2', [plan, tenant]);
      await db.query("DELETE FROM account_requests WHERE user_id=$1 AND kind='plan'", [id]);
    } else if (action === 'password' && goodPassword(password)) {
      await db.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2', [await hashPassword(password), id]);
      await db.query("DELETE FROM account_requests WHERE user_id=$1 AND kind='password'", [id]);
      await signOut();
    } else return res.status(400).json({ error: 'ጥያቄው ትክክል አይደለም (የይለፍ ቃል ቢያንስ 12 ፊደል)።' });
    const answers = { approve: 'መለያዎ ጸድቋል።', plan: 'ዕቅድዎ ወደ ' + plan + ' ተቀይሯል።', 'partner-allow': 'የፍቅረኛ ሚና ፍቃድዎ ተሰጥቷል።',
      'partner-deny': 'የፍቅረኛ ሚና ፍቃድዎ ተነስቷል።', password: 'የይለፍ ቃልዎ ተቀይሯል።', reject: 'ጥያቄዎ አልተፈቀደም (' + req.body.kind + ')።' };
    if (answers[action]) await db.query('INSERT INTO user_notices(user_id,body) VALUES($1,$2)', [id, answers[action]]);
    await db.query('INSERT INTO owner_log(action,target) VALUES($1,$2)',
      [String(action + (req.body.feature ? ' ' + req.body.feature : '')).slice(0, 24), String(email || id)]);
    res.json({ ok: true, message: 'ተፈጽሟል።' });
  }));

  app.post('/api/platform/settings', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const save = (key, value) => db.query('INSERT INTO app_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value', [key, value]);
    if (typeof req.body.announcement === 'string') await save('announcement', req.body.announcement.trim().slice(0, 500));
    if (['open', 'closed'].includes(req.body.registration)) await save('registration', req.body.registration);
    res.json({ message: 'ተቀምጧል።' });
  }));

  app.get('/api/platform/stats', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const days = await db.query("SELECT to_char(created_at,'YYYY-MM-DD') AS day, count(*)::int AS n FROM usage_events WHERE created_at>now()-interval '7 days' GROUP BY 1 ORDER BY 1 DESC");
    const log = await db.query('SELECT action,target,created_at FROM owner_log ORDER BY id DESC LIMIT 50');
    res.set('Cache-Control', 'no-store').json({ days: days.rows, log: log.rows });
  }));

  // File names and sizes only: the owner can clear space without opening anyone's files.
  app.get('/api/platform/files', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const users = await db.query('SELECT id,email FROM users');
    const emails = new Map(users.rows.map((u) => [u.id, u.email]));
    const q = await db.query('SELECT id,user_id,original_name,byte_size FROM user_files ORDER BY byte_size DESC LIMIT 1000');
    const files = q.rows.map((f) => ({ id: 'db:' + f.id, name: f.original_name, size: Number(f.byte_size), owner: emails.get(f.user_id) }));
    for (const list of vault.lists()) {
      for (const f of list) files.push({ id: 'vault:' + f.id, name: f.name, size: Number(f.size) || 0, owner: emails.get(f.ownerId) || 'owner' });
    }
    res.set('Cache-Control', 'no-store').json({ files: files.sort((a, b) => b.size - a.size) });
  }));
  // Owner-only file details and download. Every access is written to the owner log.
  const findFile = async (key) => {
    const [kind, id] = String(key || '').split(':');
    if (kind === 'db' && /^[0-9a-f-]{36}$/i.test(id)) {
      const f = (await db.query('SELECT * FROM user_files WHERE id=$1', [id])).rows[0];
      return f && { name: f.original_name, size: Number(f.byte_size), type: f.mime_type, date: f.created_at, userId: f.user_id, text: f.extracted_text, path: path.resolve(tenantRoot, f.storage_key) };
    }
    if (kind === 'vault') for (const list of vault.lists()) {
      const f = list.find((x) => String(x.id) === id);
      if (f) return { name: f.name, size: Number(f.size) || 0, type: f.mimeType || f.type, date: f.createdAt || f.uploadedAt, userId: f.ownerId, text: f.content, path: f.storedPath && path.resolve(f.storedPath) };
    }
    return null;
  };
  const onDisk = async (p) => !!p && p.startsWith(path.resolve(vault.root) + path.sep) && fsp.access(p).then(() => true, () => false);
  const logAccess = (action, name) => db.query('INSERT INTO owner_log(action,target) VALUES($1,$2)', [action, String(name).slice(0, 320)]);
  app.get('/api/platform/files/detail', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const f = await findFile(req.query.id);
    if (!f) return res.status(404).json({ error: 'ፋይሉ አልተገኘም።' });
    await logAccess('file-view', f.name);
    res.set('Cache-Control', 'no-store').json({ name: f.name, size: f.size, type: f.type || '-', date: f.date || null,
      text: String(f.text || '').slice(0, 5000), canDownload: await onDisk(f.path) });
  }));
  app.get('/api/platform/files/download', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const f = await findFile(req.query.id);
    if (!f || !(await onDisk(f.path))) return res.status(404).json({ error: 'ፋይሉ server ላይ የለም።' });
    await logAccess('file-download', f.name);
    res.set('Cache-Control', 'no-store').download(f.path, f.name, { dotfiles: 'allow' });
  }));
  app.post('/api/platform/files/delete', auth.requireUser, requireOwner, ownerOnly(async (req, res) => {
    const [kind, id] = String(req.body.id || '').split(':');
    let found = false;
    if (kind === 'vault') found = (await removeVault((item) => item.id === id)) > 0;
    else if (kind === 'db' && /^[0-9a-f-]{36}$/i.test(id)) {
      const q = await db.query('DELETE FROM user_files WHERE id=$1 RETURNING storage_key', [id]);
      for (const f of q.rows) await unlinkStored(f.storage_key);
      found = q.rows.length > 0;
    }
    if (!found) return res.status(404).json({ error: 'ፋይሉ አልተገኘም።' });
    res.json({ ok: true, message: 'ፋይሉ ተሰርዟል።' });
  }));
};
