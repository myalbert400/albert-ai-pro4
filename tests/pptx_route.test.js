const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
test('PowerPoint export is exposed by the API and the download selector', () => {
  assert.match(source, /if \(format === "pptx"\)/);
  assert.match(source, /application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation/);
  assert.match(source, /<option value="pptx">PowerPoint \(\.pptx\)<\/option>/);
  assert.match(source, /require\("\.\/pptx-export"\)/);
});
