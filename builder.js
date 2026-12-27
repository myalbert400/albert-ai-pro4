'use strict';
// Website and app builder (pro and team: one HTML file; enterprise: full stack), plus bulk history delete.
const path = require('node:path');
const JSZip = require('jszip');
const { usageMeter } = require('./usage-meter');

module.exports = function builder(app, auth, getAiClient) {
  const db = auth.pool;
  const run = (fn) => (req, res, next) => fn(req, res, req.session.user.id).catch(next);
  const plan = async (id) => (await db.query('SELECT t.plan FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.id=$1', [id])).rows[0].plan;
  app.get('/builder', (req, res) => res.sendFile(path.join(__dirname, 'public', 'builder.html')));

  const gate = run(async (req, res, me) => {
    const p = await plan(me);
    if (p === 'free') return res.status(403).json({ error: 'ድረ-ገጽ እና አፕ መፍጠሪያ ለ pro፣ team እና enterprise ዕቅዶች ብቻ ነው።' });
    if (req.body.kind === 'full' && p !== 'enterprise') return res.status(403).json({ error: 'ሙሉ (database ያለው) ፕሮጀክት ለ enterprise ዕቅድ ብቻ ነው።' });
    req.next();
  });
  app.post('/api/platform/build', auth.requireUser, (req, res, next) => { req.next = next; gate(req, res, next); }, usageMeter(db), async (req, res) => {
    const full = req.body.kind === 'full';
    const request = String(req.body.prompt || '').slice(0, 4000), code = String(req.body.code || '').slice(0, 60000);
    if (!request) return res.status(400).json({ error: 'ምን እንዲሠራ እንደሚፈልጉ ይጻፉ።' });
    const system = (full
      ? 'You build small full-stack web projects: Node.js Express backend, SQL schema, and a modern responsive front end in public/index.html with inline CSS and JS. Use parameterised queries and hashed passwords. Include package.json and README.md. Output every file as a line "=== FILE: path ===" followed by its raw content. No other text.'
      : 'You build one modern, responsive, self-contained HTML file with inline CSS and JS and no external resources. Output only the HTML.') +
      ' Refuse phishing pages, imitation of real organisations and anything harmful.';
    try {
      const result = await getAiClient().models.generateContent({
        model: process.env.BUILDER_MODEL || 'gemini-3.8-flash',
        contents: code ? 'Current project:\n' + code + '\n\nChange it as follows and return the whole project:\n' + request : request,
        config: { systemInstruction: system, temperature: 0.4, abortSignal: AbortSignal.timeout(150000) },
      });
      const text = String(result.text || '').replace(/^\s*```\w*\s*|\s*```\s*$/g, '');
      if (!text) throw new Error('empty result');
      res.json({ code: text });
    } catch (e) {
      console.error('Builder failed:', e.message);
      res.status(502).json({ error: 'መፍጠር አልተሳካም። ትንሽ ቆይተው ይሞክሩ።' });
    }
  });
  app.post('/api/platform/zip', auth.requireUser, run(async (req, res, me) => {
    const p = await plan(me), pwa = req.body.pwa === true;
    if (p === 'free' || (!pwa && p !== 'enterprise')) return res.status(403).json({ error: 'ለዚህ ዕቅድ አልተፈቀደም።' });
    const zip = new JSZip(), parts = String(req.body.code || '').split(/^=== FILE: (.+?) ===\s*$/m);
    if (pwa) {
      // An installable web app: host these files over HTTPS, then package the address with pwabuilder.com.
      const head = '<link rel="manifest" href="manifest.json"><script>if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js")</script>';
      const html = String(req.body.code || '');
      zip.file('index.html', html.includes('</head>') ? html.replace('</head>', () => head + '</head>') : head + html);
      zip.file('manifest.json', JSON.stringify({ name: 'My App', short_name: 'My App', start_url: '.', display: 'standalone', background_color: '#0b0d17', theme_color: '#0b0d17', icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }] }));
      zip.file('icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#7c5cff"/></svg>');
      zip.file('sw.js', "self.addEventListener('fetch',e=>e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open('app').then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request))))");
    }
    for (let i = 1; !pwa && i < parts.length; i += 2) {
      const name = path.posix.normalize(parts[i].trim().replace(/\\/g, '/'));
      if (!name.startsWith('..') && !path.posix.isAbsolute(name)) zip.file(name, parts[i + 1]);
    }
    res.type('application/zip').send(await zip.generateAsync({ type: 'nodebuffer' }));
  }));

  app.get('/api/platform/chats', auth.requireUser, run(async (req, res, me) => {
    const q = await db.query('SELECT id,title,updated_at FROM conversations WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 500', [me]);
    res.set('Cache-Control', 'no-store').json({ chats: q.rows });
  }));
  app.post('/api/platform/chats/delete', auth.requireUser, run(async (req, res, me) => {
    if (req.body.all === true) await db.query('DELETE FROM conversations WHERE user_id=$1', [me]);
    else {
      const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500);
      await db.query('DELETE FROM conversations WHERE user_id=$1 AND id=ANY($2::uuid[])', [me, ids]);
    }
    res.json({ message: 'ተሰርዟል።' });
  }));
};
