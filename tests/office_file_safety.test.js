'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { limitExtractedText, assertOfficeZipLimits, MAX_OFFICE_ZIP_ENTRIES, MAX_OFFICE_UNCOMPRESSED_BYTES } = require('../office-file-safety');
test('bounds extracted text and signals truncation',()=>{assert.match(limitExtractedText('x'.repeat(20),10),/Content truncated/);assert.equal(limitExtractedText('short',10),'short')});
test('rejects excessive archive entry count',()=>{const files=Object.fromEntries(Array.from({length:MAX_OFFICE_ZIP_ENTRIES+1},(_,i)=>[String(i),{_data:{uncompressedSize:0}}]));assert.throws(()=>assertOfficeZipLimits({files}),/too many archive entries/)});
test('rejects expanded archives over 100 MB',()=>{assert.throws(()=>assertOfficeZipLimits({files:{a:{_data:{uncompressedSize:MAX_OFFICE_UNCOMPRESSED_BYTES}},b:{_data:{uncompressedSize:1}}}}),/100 MB/)});
test('accepts ordinary archive',()=>assert.doesNotThrow(()=>assertOfficeZipLimits({files:{'word/document.xml':{_data:{uncompressedSize:2048}}}})));
