# Albert AI Pro 4.0.0-rc.46

## Implemented
- Added private file upload, download, and delete endpoints under `/api/workspace/files`.
- Uploads require an authenticated SaaS user, use memory-backed multipart parsing with one-file and 35 MB limits, and store files under a generated tenant/user/file UUID path.
- Files are created with restrictive directory/file permissions; original filenames are sanitized and never used as storage paths.
- Database metadata is inserted only after the file is written; failed metadata writes remove the orphaned file.
- Download and delete queries enforce both tenant ID and owner user ID. Downloads use no-store and nosniff headers.
- Existing conversation CRUD and user memory APIs remain tenant/user scoped. The legacy shared vault remains disabled by default for SaaS tenants.
- Chapa and Telebirr remain unchanged and paused.

## Validation limits
Source regression tests and syntax checks are included. Live PostgreSQL, upload/download browser integration, Google OAuth, real video-provider integration, and PowerPoint open/round-trip tests still require a configured staging environment. RC46 is not production-certified.
