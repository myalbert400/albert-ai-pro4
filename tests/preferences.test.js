const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const server = fs.readFileSync(require.resolve('../server'), 'utf8');
const portal = fs.readFileSync(require.resolve('../public/portal.html'), 'utf8');
const css = fs.readFileSync(require.resolve('../public/theme.css'), 'utf8');
const preferences = fs.readFileSync(require.resolve('../public/preferences.js'), 'utf8');
test('assistant theme preference is available and persisted', () => {
  assert.match(server, /data-pref-theme/);
  assert.match(preferences, /albert_ai_pro_theme/);
  assert.match(preferences, /setAttribute\('data-mode', mode\)/);
});
test('Amharic and English selection persists across assistant visits', () => {
  assert.match(server, /albert_ai_pro_language/);
  assert.match(server, /savedLanguage === "am" \|\| savedLanguage === "en"/);
  assert.match(preferences, /albert_ai_pro_language/);
});
test('portal exposes language and theme controls on sign-in and dashboard', () => {
  assert.ok((portal.match(/data-pref-theme/g) || []).length >= 2);
  assert.ok((portal.match(/data-pref-language/g) || []).length >= 2);
  assert.match(portal, /preferences\.js/);
});
test('light theme has readable portal surfaces and controls', () => {
  assert.match(css, /:root\[data-mode="light"\] \.authcard/);
  assert.match(css, /:root\[data-mode="light"\] \.side/);
});

test('only the approved browser assets are served from the public directory', () => {
  assert.match(server, /"\/theme\.css", "\/preferences\.js", "\/notify\.js", "\/extras\.js"/);
  assert.match(server, /path\.basename\(req\.path\)/);
  assert.doesNotMatch(server, /express\.static\(path\.join\(__dirname, "public"\)\)/);
});
