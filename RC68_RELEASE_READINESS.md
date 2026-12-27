# RC68 Release Readiness

- [x] Video Studio form and responsive UI added.
- [x] CSRF-aware authenticated job creation.
- [x] Optional image type and size validation in browser; server validation remains authoritative.
- [x] Bounded polling and safe video element creation (no provider URL injected as HTML).
- [ ] Apply migration 008 (`npm run db:migrate`).
- [ ] Configure and verify the selected Replicate model's exact input schema.
- [ ] Run `npm ci`, `npm run verify:local`, and `npm test` on Node.js 20+.
- [ ] Test in a real browser with a valid provider token and PostgreSQL.
- [ ] Verify output playback and download on target devices.

Chapa and Telebirr remain intentionally out of scope.
