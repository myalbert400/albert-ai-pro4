'use strict';
// Memory, problem reports, self-service account deletion and daily backups.
const path = require('node:path');
const fsp = require('node:fs/promises');
const argon2 = require('argon2');

module.exports = function extras(app, auth, vault) {
  const db = auth.pool;
  let ready;
  const ensure = () => ready || (ready = db.query(`
    CREATE TABLE IF NOT EXISTS user_notes(id SERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, note VARCHAR(300) NOT NULL);
    CREATE TABLE IF NOT EXISTS support_reports(id SERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, body VARCHAR(2000) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`)
    .catch((e) => { ready = null; throw e; }));
  const route = (method, url, fn) => app[method](url, auth.requireUser, (req, res, next) => ensure().then(() => fn(req, res, req.session.user.id)).catch(next));

  for (const file of ['extras.js', 'manifest.json', 'icon.svg', 'bg.svg', 'bg.jpg', 'notify.js']) {
    app.get('/' + file, (req, res) => res.sendFile(path.join(__dirname, 'public', file), (e) => { if (e && !res.headersSent) res.status(404).end(); }));
  }
  route('get', '/api/platform/notes', async (req, res, me) => {
    const q = await db.query('SELECT id,note FROM user_notes WHERE user_id=$1 ORDER BY id', [me]);
    res.json({ notes: q.rows });
  });
  route('post', '/api/platform/notes', async (req, res, me) => {
    const note = String(req.body.note || '').trim().slice(0, 300);
    if (req.body.remove) await db.query('DELETE FROM user_notes WHERE id=$1 AND user_id=$2', [Number(req.body.remove) || 0, me]);
    else if (note) await db.query('INSERT INTO user_notes(user_id,note) SELECT $1,$2 WHERE (SELECT count(*) FROM user_notes WHERE user_id=$1) < 50', [me, note]);
    res.json({ ok: true });
  });
  route('post', '/api/platform/report', async (req, res, me) => {
    const body = String(req.body.body || '').trim().slice(0, 2000);
    if (body) await db.query('INSERT INTO support_reports(user_id,body) VALUES($1,$2)', [me, body]);
    res.json({ message: 'ተልኳል። እናመሰግናለን።' });
  });
  route('get', '/api/platform/reports', async (req, res, me) => {
    const owner = await db.query("SELECT 1 FROM users WHERE id=$1 AND role='owner'", [me]);
    if (!owner.rowCount) return res.status(403).json({ error: 'Owner access required' });
    const q = await db.query('SELECT r.id,u.email,r.body,r.created_at FROM support_reports r JOIN users u ON u.id::text=r.user_id::text ORDER BY r.id DESC LIMIT 100');
    res.json({ reports: q.rows });
  });
  route('post', '/api/platform/reports/delete', async (req, res, me) => {
    const owner = await db.query("SELECT 1 FROM users WHERE id=$1 AND role='owner'", [me]);
    if (!owner.rowCount) return res.status(403).json({ error: 'Owner access required' });
    await db.query('DELETE FROM support_reports WHERE id=$1', [Number(req.body.id) || 0]);
    res.json({ message: 'ሪፖርቱ ተሰርዟል።' });
  });
  route('post', '/api/platform/delete-me', async (req, res, me) => {
    const q = await db.query('SELECT tenant_id,role,password_hash FROM users WHERE id=$1', [me]);
    const u = q.rows[0];
    if (!u || u.role === 'owner') return res.status(400).json({ error: 'የባለቤት መለያ አይሰረዝም።' });
    if (!u.password_hash || !(await argon2.verify(u.password_hash, String(req.body.password || '')))) return res.status(403).json({ error: 'የይለፍ ቃሉ ትክክል አይደለም።' });
    const files = await db.query('SELECT storage_key FROM user_files WHERE user_id=$1', [me]);
    const root = path.resolve(vault.root, 'tenant-files');
    for (const f of files.rows) {
      const target = path.resolve(root, f.storage_key);
      if (target.startsWith(root + path.sep)) await fsp.rm(target, { force: true });
    }
    for (const list of vault.lists()) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].ownerId !== me) continue;
        const [item] = list.splice(i, 1);
        if (item.storedPath) await fsp.rm(item.storedPath, { force: true });
      }
    }
    await vault.save();
    const n = await db.query('SELECT count(*)::int AS n FROM users WHERE tenant_id=$1', [u.tenant_id]);
    if (n.rows[0].n === 1) await db.query('DELETE FROM tenants WHERE id=$1', [u.tenant_id]);
    else await db.query('DELETE FROM users WHERE id=$1', [me]);
    req.session.destroy(() => res.json({ message: 'መለያዎ ተሰርዟል።' }));
  });

  // Daily copy of every table and uploaded file into backups/, keeping the last 7 days.
  async function backup() {
    const dir = path.join(vault.root, 'backups', new Date().toISOString().slice(0, 10));
    await fsp.mkdir(dir, { recursive: true });
    const tables = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    for (const { tablename } of tables.rows) {
      const rows = await db.query('SELECT * FROM "' + tablename.replace(/"/g, '""') + '"');
      await fsp.writeFile(path.join(dir, tablename + '.json'), JSON.stringify(rows.rows));
    }
    for (const folder of ['data', 'uploads', 'tenant-files']) {
      await fsp.cp(path.join(vault.root, folder), path.join(dir, folder), { recursive: true }).catch((e) => { if (e.code !== 'ENOENT') throw e; });
    }
    const days = (await fsp.readdir(path.dirname(dir))).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();
    for (const old of days.slice(0, -7)) await fsp.rm(path.join(path.dirname(dir), old), { recursive: true, force: true });
    console.log('Backup saved to', dir);
  }
  const runBackup = () => backup().catch((e) => console.error('Backup failed:', e.message));
  setTimeout(runBackup, 10000).unref();
  setInterval(runBackup, 24 * 60 * 60 * 1000).unref();
};
