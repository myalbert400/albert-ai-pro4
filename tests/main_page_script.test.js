const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('main page script parses after template processing', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const i = s.indexOf('const HTML_PAGE = `');
  const ctx = { OWNER_DEFAULT: 'Albert' };
  vm.runInNewContext(s.slice(i, s.indexOf('app.get("/", function', i)).replace('const HTML_PAGE', 'var HTML_PAGE'), ctx);
  const page = ctx.HTML_PAGE;
  new vm.Script(page.slice(page.indexOf('<script>') + 8, page.lastIndexOf('</script>')));
});
