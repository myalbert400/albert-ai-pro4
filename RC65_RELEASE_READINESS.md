# RC65 Release Readiness

Status: source archive prepared; not production-certified and not Windows-verified.

Verified:
- `node --check server.js`
- `node --check spreadsheet-safety.js`
- `node --test tests/spreadsheet_safety.test.js` (3/3 pass)
- JSZip is declared directly in package.json and package-lock.json.

Not verified:
- Clean `npm ci` (timed out in this environment).
- Full `npm run verify:local`, `npm run test:pptx`, and `npm test`.
- Windows setup, Inno Setup compilation, install/uninstall, and runtime behavior.
- Live Gemini/OAuth/PostgreSQL staging, tenant isolation, upload controls, backup/restore, TLS, load, and independent security review.

Before production, run `npm ci`, `npm run verify:local`, `npm run test:pptx`, and `npm test` on a clean network-enabled Node.js 20+ host. Compile `AlbertAIPro.iss` with Inno Setup 6 on Windows and test on clean Windows 10/11.
