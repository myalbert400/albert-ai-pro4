// Notification bell and terms link, shared by the dashboard, account and chat pages.
(function () {
  if (window.notifyLoaded) return;
  window.notifyLoaded = true;
  const make = (tag, text, parent, css) => { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css || ''; parent.appendChild(e); return e; };
  const wrap = make('div', '', document.body, 'position:fixed;right:14px;bottom:88px;z-index:400;display:none;text-align:right');
  const panel = make('div', '', wrap, 'display:none;text-align:left;width:min(340px,88vw);max-height:55vh;overflow:auto;background:#151a2e;color:#f3f4ff;border:1px solid #2a2f4a;border-radius:18px;padding:12px;margin-bottom:8px;box-shadow:0 18px 50px rgba(0,0,0,.5)');
  const bell = make('button', '🔔', wrap, 'font-size:18px;padding:12px 16px;border:0;border-radius:99px;cursor:pointer;background:linear-gradient(120deg,#7c5cff,#2f7cf6);color:#fff');
  let items = [];
  const key = (i) => i.text + '|' + (i.at || '');
  const seen = () => JSON.parse(localStorage.getItem('seenNotices') || '[]');
  const count = () => { const n = items.filter((i) => !seen().includes(key(i))).length; bell.textContent = n ? '🔔 ' + n : '🔔'; };
  
  bell.onclick = () => {
    const open = panel.style.display === 'none';
    panel.style.display = open ? 'block' : 'none';
    if (!open) return;
    panel.textContent = '';
    if (!items.length) make('p', 'አዲስ ማሳወቂያ የለም።', panel);
    
    for (const i of items) {
      const row = make('a', i.text, panel, 'display:block;padding:10px 4px;border-bottom:1px solid #2a2f4a;color:#f3f4ff;text-decoration:none');
      // If user is owner or admin, redirect to chat/owner panel where requests are handled, else account
      row.href = (window.isOwner || localStorage.getItem('role') === 'owner' || document.body.textContent.includes('የባለቤት መዝገብ')) ? '/chat' : '/account';
    }
    
    const terms = make('a', '📄 ደንብና ግላዊነት', panel, 'display:block;padding:10px 4px;color:#a99bff');
    terms.href = '/privacy.html';
    localStorage.setItem('seenNotices', JSON.stringify(items.map(key)));
    count();
  };

  const load = () => fetch('/api/platform/notifications').then((r) => r.ok ? r.json() : null).then((d) => {
    if (!d) return;
    wrap.style.display = 'block';
    const fresh = d.items.filter((i) => !seen().includes(key(i)) && !items.some((o) => key(o) === key(i)));
    items = d.items;
    count();
    if (fresh.length && window.Notification && Notification.permission === 'granted') new Notification('Albert AI Pro', { body: fresh[0].text });
  }).catch(() => {});

  bell.addEventListener('click', () => { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); });
  load();
  setInterval(load, 30000);
})();