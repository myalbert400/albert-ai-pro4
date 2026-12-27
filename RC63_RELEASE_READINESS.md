# RC63 Release Readiness

Status: source package prepared; not production-certified.

Changes: CSV formula neutralization is applied to the actual CSV export route; Windows setup/launch scripts and an Inno Setup definition are included.

Not verified: no Windows host or Inno Setup compiler was available, so no `.exe` was compiled and Windows install/uninstall was not tested. Run `npm ci`, `npm run verify:local`, `npm run test:pptx`, and the full test suite on a clean supported host. Verify generated CSV/XLSX/DOCX/PPTX in their target applications. Complete PostgreSQL/OAuth/Gemini staging, tenant isolation, upload/rate-limit, backup/restore, TLS, load, and independent security tests before production.
