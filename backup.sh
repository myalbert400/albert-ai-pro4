#!/usr/bin/env bash
# Daily backup: PostgreSQL dump + app data. Copy ./backups off the server regularly.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
ts="$(date +%F-%H%M)"
docker compose exec -T db pg_dump -U albert albert_ai | gzip > "backups/db-$ts.sql.gz"
docker compose exec -T app tar czf - -C /var/lib/albert-ai . > "backups/appdata-$ts.tgz"
ls -1t backups/db-* 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t backups/appdata-* 2>/dev/null | tail -n +15 | xargs -r rm -f
echo "Backup saved: backups/db-$ts.sql.gz and backups/appdata-$ts.tgz"
