# RC46 release readiness

RC46 adds authenticated, tenant- and user-scoped private file upload/download/delete. Stored paths use generated UUIDs partitioned by tenant and user; user-supplied filenames are metadata only. The route limits uploads to one file and 35 MB, uses restrictive local filesystem permissions, and deletes an uploaded file if metadata insertion fails. Conversation persistence CRUD and private memory APIs are retained from RC45.

Important deployment constraint: local disk storage must be on a persistent private volume shared by all app instances that serve the same files. Ephemeral serverless filesystems are not suitable. Before production, migrate this adapter to private object storage (or provision durable encrypted storage), add malware scanning and file type/content validation, add quota enforcement, and test cleanup/reconciliation after crashes.

Run `npm ci`, `npm run verify:local`, `npm test`, and `npm run test:pptx` in a clean network-enabled environment. Verify with staging PostgreSQL that cross-tenant and cross-user reads/downloads/deletes return 404. Test upload/download/delete from a browser and confirm stored bytes and metadata. Google OAuth live verification, actual chat UI history wiring, real video provider, Windows installer, independent security review, backup/restore, monitoring, and rollback remain outstanding.

Chapa and Telebirr remain paused and unchanged. RC46 is a development candidate, not production-ready.
