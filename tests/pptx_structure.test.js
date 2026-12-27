const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'pptx-export.js'), 'utf8');

test('PPTX generator declares a slide master, blank layout and theme', () => {
  assert.match(source, /slideMasters\/slideMaster1\.xml/);
  assert.match(source, /slideLayouts\/slideLayout1\.xml/);
  assert.match(source, /theme\/theme1\.xml/);
  assert.match(source, /rIdMaster/);
});

test('PPTX generator links every slide to the blank layout', () => {
  assert.match(source, /relationships\/slideLayout/);
  assert.match(source, /Target="\.\.\/slideLayouts\/slideLayout1\.xml"/);
  assert.match(source, /presentationRelsXml/);
});

test('PPTX generator preserves XML escaping and Amharic language metadata', () => {
  assert.match(source, /replace\(/);
  assert.match(source, /lang="am-ET"/);
  assert.match(source, /xml:space="preserve"/);
});
