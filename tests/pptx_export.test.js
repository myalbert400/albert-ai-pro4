const test = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const { createPptx, splitIntoSlides } = require('../pptx-export');

test('PowerPoint export creates a readable OOXML package with slide content', async () => {
  const buffer = await createPptx({ title: 'Albert AI Pro', text: '# Overview\n- First point\n- Second point\n## Next\nDetails' });
  const zip = await JSZip.loadAsync(buffer);
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('ppt/presentation.xml'));
  const slideNames = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  assert.equal(slideNames.length, 2);
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.match(slide, /Overview/);
  assert.match(slide, /First point/);
  assert.match(slide, /Second point/);
});

test('PowerPoint export escapes XML and splits long content into slides', async () => {
  const groups = splitIntoSlides(Array.from({ length: 15 }, (_, i) => `Line ${i + 1}`).join('\n'), 7);
  assert.equal(groups.length, 3);
  const buffer = await createPptx({ title: 'A & B', text: 'A < B & C' });
  const zip = await JSZip.loadAsync(buffer);
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.match(slide, /A &lt; B &amp; C/);
});
