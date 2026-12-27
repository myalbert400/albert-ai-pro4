(function () {
  const $ = (id) => document.getElementById(id);
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;width:100%';
  const bar = document.querySelector('.quick-bar') || document.body;
  // Extra tools sit behind one menu button so the chat page stays clean.
  const menu = document.createElement('details');
  menu.style.cssText = 'width:100%';
  const title = document.createElement('summary');
  title.textContent = '🧰 መሳሪያዎች'; title.className = 'quick-pill';
  title.style.cssText = 'display:inline-block;cursor:pointer;padding:7px 14px;list-style:none;margin-bottom:6px';
  menu.append(title, box);
  bar.appendChild(menu);
  const button = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'quick-pill'; b.textContent = label; b.onclick = () => fn(b); box.appendChild(b); return b; };
  async function api(url, body) {
    const o = {};
    if (body) {
      const t = await (await fetch('/api/auth/csrf')).json();
      o.method = 'POST'; o.headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': t.csrfToken }; o.body = JSON.stringify(body);
    }
    const r = await fetch(url, o); const d = await r.json().catch(() => ({}));
    if (!r.ok) { alert(d.error || 'አልተሳካም'); throw new Error('failed'); }
    return d;
  }
  let search = false, talking = false, listener = null;
  window.chatExtras = () => ({ webSearch: search });
  const send = () => $('sendBtn').click();
  const lastText = (who) => { const all = document.querySelectorAll('#chat .msg.' + who); return all.length ? all[all.length - 1].innerText : ''; };

  button('🌐 ፍለጋ፦ ጠፍቷል', (b) => { search = !search; b.textContent = '🌐 ፍለጋ፦ ' + (search ? 'በርቷል' : 'ጠፍቷል'); });
  button('🧠 ትውስታ', async () => {
    const { notes } = await api('/api/platform/notes');
    const answer = prompt(notes.map((n, i) => (i + 1) + '. ' + n.note).join('\n') + '\n\nአዲስ እንዲያስታውስ የሚፈልጉትን ይጻፉ፤ ለማጥፋት ቁጥሩን ብቻ ይጻፉ።');
    if (!answer) return;
    const picked = /^\d+$/.test(answer) && notes[Number(answer) - 1];
    await api('/api/platform/notes', picked ? { remove: picked.id } : { note: answer });
  });
  button('🎙 የድምፅ ውይይት', (b) => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) return alert('ይህ ብሮውዘር አይደግፍም፤ Edge ወይም Chrome ይጠቀሙ።');
    talking = !talking; b.textContent = talking ? '⏹ ውይይቱን አቁም' : '🎙 የድምፅ ውይይት';
    if (!talking) { if (listener) listener.abort(); speechSynthesis.cancel(); return; }
    const listen = () => {
      if (!talking) return;
      // Wait until the reply has finished being read aloud.
      if (speechSynthesis.speaking || $('sendBtn').disabled) return setTimeout(listen, 600);
      listener = new Recognition();
      listener.lang = $('langSelect').value === 'am' ? 'am-ET' : 'en-US';
      listener.onresult = (e) => { $('promptInput').value = e.results[0][0].transcript; send(); };
      listener.onerror = (e) => { if (e.error === 'not-allowed') talking = false; };
      listener.onend = () => setTimeout(listen, 1500);
      listener.start();
    };
    listen();
  });
  button('⏹ ንባብ አቁም', () => speechSynthesis.cancel());
  button('📋 ኮፒ', () => navigator.clipboard.writeText(lastText('bot')));
  button('🔁 ደግመህ መልስ', () => { const q = lastText('user'); if (q) { $('promptInput').value = q; send(); } });
  button('⏰ አስታውሰኝ', () => {
    const what = prompt('ምን ላስታውስዎ?'); const minutes = Number(what && prompt('ከስንት ደቂቃ በኋላ?'));
    if (!(minutes > 0 && minutes <= 1440)) return;
    const list = JSON.parse(localStorage.getItem('reminders') || '[]');
    list.push({ what: what, at: Date.now() + minutes * 60000 }); localStorage.setItem('reminders', JSON.stringify(list));
  });
  // Owner's announcement, refreshed every minute.
  const note = document.createElement('div');
  note.style.cssText = 'display:none;width:100%;padding:8px 12px;border-radius:12px;background:#3a2f6b;color:#fff';
  bar.prepend(note);
  const announce = () => fetch('/api/platform/settings').then((r) => r.json()).then((s) => { note.textContent = '📢 ' + (s.announcement || ''); note.style.display = s.announcement ? 'block' : 'none'; }).catch(() => {});
  fetch('/api/platform/settings').then((r) => r.ok && announce()).catch(() => {});
  setInterval(announce, 60000);
  // Tells the server this page is still open, for the owner's online indicator.
  setInterval(() => fetch('/api/platform/me').catch(() => {}), 60000);
  setInterval(() => {
    const list = JSON.parse(localStorage.getItem('reminders') || '[]');
    const due = list.filter((r) => r.at <= Date.now());
    if (!due.length) return;
    localStorage.setItem('reminders', JSON.stringify(list.filter((r) => r.at > Date.now())));
    alert('⏰ ' + due.map((r) => r.what).join(', '));
  }, 15000);
  button('⚑ ችግር አሳውቅ', async () => { const body = prompt('ምን ችግር አጋጠመዎት?'); if (body) alert((await api('/api/platform/report', { body: body })).message); });
  document.body.appendChild(Object.assign(document.createElement('script'), { src: '/notify.js' }));
  const make = document.createElement('a'); make.href = '/builder'; make.textContent = '🛠 ድረ-ገጽ/አፕ ፍጠር'; box.appendChild(make);
  // Greet people by their own name, and show the owner-only role only to the owner.
  fetch('/api/platform/me').then((r) => r.ok ? r.json() : null).then((me) => {
    if (!me || !me.name) return;
    if (me.role !== 'owner') { const o = document.querySelector('#personaRole option[value="security"]'); if (o) o.remove(); }
    document.querySelectorAll('.profile-display-name').forEach((e) => { e.textContent = me.name; });
    const first = document.querySelector('#chat .msg.bot');
    if (first) first.textContent = first.textContent.replace('Albert', me.name);
  }).catch(() => {});
  const link = document.createElement('a'); link.href = '/privacy.html'; link.textContent = 'ደንብና ግላዊነት'; box.appendChild(link);
})();

// Phone menu, light/dark switch, attach buttons, history search and persona pictures.
(function () {
  const $ = (id) => document.getElementById(id);
  const pill = (label, parent, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'quick-pill'; b.textContent = label; b.onclick = fn; parent.appendChild(b); return b; };
  const card = document.querySelector('.profile-card');
  if (card) {
    const side = card.parentElement; side.id = 'sidepane';
    pill('☰', document.body, () => side.classList.toggle('open')).id = 'menuBtn';
  }
  const bar = document.querySelector('.quick-bar details > div') || document.body;
  const setMode = (m) => { document.documentElement.dataset.mode = m; localStorage.setItem('mode', m); };
  setMode(localStorage.getItem('mode') || 'dark');
  pill('🌓 ብሩህ/ጨለማ', bar, () => setMode(document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark'));
  const composer = document.querySelector('.composer');
  if (composer) {
    if ($('analysisFile')) pill('📎 PDF/ፋይል', composer, () => $('analysisFile').click());
    if ($('imgGalleryInput')) pill('🖼 ፎቶ', composer, () => { $('imgGalleryInput').click(); if (card) $('sidepane').classList.add('open'); });
  }
  pill('🕘 ታሪክ', bar, async () => {
    const r = await fetch('/api/platform/chats'); if (!r.ok) return;
    const { chats } = await r.json();
    const panel = document.createElement('dialog');
    panel.style.cssText = 'width:min(440px,92vw);max-height:80vh;border-radius:16px;background:#151a2e;color:#fff;border:1px solid #2a2f4a';
    const find = document.createElement('input'); find.placeholder = 'ፈልግ…'; find.style.width = '100%';
    const list = document.createElement('div'); panel.append(find, list);
    const show = () => {
      list.textContent = '';
      for (const c of chats.filter((x) => x.title.toLowerCase().includes(find.value.toLowerCase()))) {
        const a = document.createElement('a'); a.href = '/?conversation=' + encodeURIComponent(c.id); a.textContent = c.title;
        a.style.cssText = 'display:block;padding:10px 4px'; list.appendChild(a);
      }
    };
    find.oninput = show; show();
    pill('ዝጋ', panel, () => panel.remove());
    document.body.appendChild(panel); panel.showModal();
  });
  // AI character pictures for Adam and Hiwan.
  const face = () => document.querySelectorAll('#chat .bot-msg-avatar:not([data-face])').forEach((a) => {
    if (!$('personaRole') || !$('personaRole').value) return;
    a.dataset.face = '1'; a.textContent = $('personaGender').value === 'female' ? '👩🏾' : '👨🏾';
  });
  if ($('chat')) new MutationObserver(face).observe($('chat'), { childList: true });
})();

// Replace technical error text in the chat with a plain explanation.
(function () {
  const chat = document.getElementById('chat');
  if (!chat) return;
  const reasons = [
    [/429|quota|limit reached|RESOURCE_EXHAUSTED/i, 'የአጠቃቀም ገደቡ አልቋል። ቆይተው ይሞክሩ ወይም ዕቅድዎን ያሳድጉ።'],
    [/503|UNAVAILABLE|high demand|timed? ?out/i, 'አገልግሎቱ አሁን ተጨናንቋል። ከ1 ደቂቃ በኋላ ደግመው ይሞክሩ።'],
    [/401|sign in|authentication|CSRF/i, 'ክፍለ ጊዜዎ አልቋል። ገጹን አድሰው ደግመው ይግቡ።'],
    [/fetch|network|interrupted/i, 'ግንኙነት ተቋርጧል። ኢንተርኔትዎን ያረጋግጡ።'],
  ];
  new MutationObserver(() => {
    chat.querySelectorAll('.msg.bot:not([data-checked])').forEach((m) => {
      m.dataset.checked = '1';
      const text = m.textContent.trim();
      if (!/^(Error|Image error|ስህተት)/i.test(text)) return;
      const hit = reasons.find((r) => r[0].test(text));
      console.warn(text);
      m.textContent = '⚠️ ' + (hit ? hit[1] : 'ጥያቄው አልተሳካም። ደግመው ይሞክሩ፤ ከቀጠለ "ችግር አሳውቅ" ይጫኑ።');
    });
  }).observe(chat, { childList: true, subtree: true });
})();
