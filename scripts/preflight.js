'use strict';
// RC71: fail early with a clear message when dependencies were not installed
// (release zips ship without node_modules; run `npm ci` first).
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) { console.error(`Node.js 22+ required (found ${process.versions.node}).`); process.exit(1); }
const missing = Object.keys(pkg.dependencies || {}).filter(name => !fs.existsSync(path.join(root, 'node_modules', name, 'package.json')));
if (missing.length) {
  console.error('Missing installed dependencies: ' + missing.join(', '));
  console.error('Run `npm ci` in the project folder, then try again.');
  process.exit(1);
}
console.log('Preflight passed: Node.js ' + process.versions.node + ', ' + Object.keys(pkg.dependencies || {}).length + ' dependencies installed.');
