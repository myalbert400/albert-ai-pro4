(function () {
  'use strict';
  var THEME_KEY = 'albert_ai_pro_theme';
  var LANG_KEY = 'albert_ai_pro_language';
  function read(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch (_) { return fallback; } }
  function write(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
  function applyTheme(value) {
    var mode = value === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-mode', mode);
    document.querySelectorAll('[data-pref-theme]').forEach(function (el) {
      el.textContent = mode === 'light' ? '☀ Light' : '☾ Dark';
      el.setAttribute('aria-label', mode === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
      el.setAttribute('aria-pressed', mode === 'light' ? 'true' : 'false');
    });
    write(THEME_KEY, mode);
  }
  function applyLanguage(value) {
    var lang = value === 'am' ? 'am' : 'en';
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-pref-language]').forEach(function (el) { el.value = lang; });
    write(LANG_KEY, lang);
    var am = lang === 'am';
    var text = {
      authTitle: am ? (document.getElementById('nameField') && !document.getElementById('nameField').classList.contains('hidden') ? 'መለያ ይፍጠሩ' : 'እንኳን ደህና መጡ') : (document.getElementById('nameField') && !document.getElementById('nameField').classList.contains('hidden') ? 'Create your account' : 'Welcome back'),
      authSub: am ? (document.getElementById('nameField') && !document.getElementById('nameField').classList.contains('hidden') ? 'የግል AI የሥራ ቦታዎን ይጀምሩ።' : 'ወደ የግል AI የሥራ ቦታዎ ለመቀጠል ይግቡ።') : 'Sign in to continue to your private AI workspace.',
      authSubmit: am ? (document.getElementById('nameField') && !document.getElementById('nameField').classList.contains('hidden') ? 'መለያ ይፍጠሩ' : 'ግባ') : (document.getElementById('nameField') && !document.getElementById('nameField').classList.contains('hidden') ? 'Create account' : 'Sign in'),
      switchAuth: am ? 'አዲስ ነዎት? መለያ ይፍጠሩ' : 'New here? Create an account',
      forgotPassword: am ? 'የይለፍ ቃል ረሱ?' : 'Forgot password?',
      logout: am ? 'ውጣ' : 'Sign out',
      welcome: am ? 'የሥራ ቦታዎ' : 'Your workspace',
      dashboardSubtitle: am ? 'የAI እንቅስቃሴዎን በአንድ ቦታ ይመልከቱ።' : 'A clear view of your AI activity.',
      quickActionsTitle: am ? 'ፈጣን እርምጃዎች' : 'Quick actions',
      videoStudioTitle: am ? 'AI ቪዲዮ ስቱዲዮ' : 'AI Video Studio',
      conversationsTitle: am ? 'የቅርብ ጊዜ ውይይቶች' : 'Recent conversations',
      assistantLink: am ? '✧  AI ረዳት' : '✧  AI Assistant',
      filesLink: am ? '▤  ፋይሎቼ እና እውቀት' : '▤  My files & Knowledge',
      overviewLink: am ? '◈  አጠቃላይ እይታ' : '◈  Overview',
      dashboardSubtitle: am ? 'የAI እንቅስቃሴዎን በአንድ ቦታ ይመልከቱ።' : 'A clear view of your AI activity.'
    };
    Object.keys(text).forEach(function (id) { var el = document.getElementById(id); if (el) el.textContent = text[id]; });
    var nav = document.querySelector('.nav');
    if (nav) { var first = nav.querySelector('button.active'); if (first) first.textContent = text.overviewLink; }
    var links = document.querySelectorAll('.nav button');
    links.forEach(function (el) {
      if (el.getAttribute('onclick') && el.getAttribute('onclick').indexOf("location.href='/'") >= 0) el.textContent = text.assistantLink;
      if (el.getAttribute('onclick') && el.getAttribute('onclick').indexOf("focus=files") >= 0) el.textContent = text.filesLink;
    });
    document.querySelectorAll('[data-pref-theme]').forEach(function (el) { el.textContent = read(THEME_KEY, 'dark') === 'light' ? (am ? '☀ ብርሃን' : '☀ Light') : (am ? '☾ ጨለማ' : '☾ Dark'); });
  }
  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(read(THEME_KEY, 'dark'));
    applyLanguage(read(LANG_KEY, 'en'));
    document.querySelectorAll('[data-pref-theme]').forEach(function (el) { el.addEventListener('click', function () { applyTheme(read(THEME_KEY, 'dark') === 'light' ? 'dark' : 'light'); }); });
    document.querySelectorAll('[data-pref-language]').forEach(function (el) { el.addEventListener('change', function () { applyLanguage(el.value); }); });
  });
  window.AlbertPreferences = { applyTheme: applyTheme, applyLanguage: applyLanguage };
})();
