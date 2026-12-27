# Albert AI Pro 4.0.0 RC41 — Release readiness

RC41 improves the source-level PowerPoint OOXML package structure. It adds the expected slide master, blank slide layout, theme, and relationship links, and labels slide text as Amharic (`am-ET`). Regression tests cover the source wiring and syntax check.

## Verified in this environment
- JavaScript syntax checks, including `pptx-export.js`.
- Source smoke test.
- Dependency-light core tests, including PPTX structure regression tests.
- Package version consistency and ZIP archive integrity at release packaging.

## Still unverified / production blockers
1. `npm ci` did not complete in this environment; JSZip is unavailable here.
2. Actual PPTX generation, OOXML validation, and opening in LibreOffice / PowerPoint remain untested.
3. Full dependency-backed test suite and browser E2E remain unrun.
4. PostgreSQL staging, email delivery, account lifecycle, and two-tenant isolation require deployment testing.
5. Google OAuth and a real video provider require configuration and end-to-end tests before they can be advertised.
6. Independent security review, load test, backup/restore drill, observability, TLS/proxy and rollback checks remain required.

Chapa and Telebirr remain paused and untouched. **RC41 is a development handoff, not a production-ready release.**

## Additional integration smoke performed
A two-slide sample containing Amharic text and XML-special characters was assembled with a temporary local ZIP harness, all XML parts parsed successfully, and LibreOffice opened the `.pptx` and converted it to PDF. This validates the generated OOXML structure in that harness; it does **not** replace running the repository's actual JSZip-backed `npm run test:pptx`, which remains blocked by the missing dependency.
