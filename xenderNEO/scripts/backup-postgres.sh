#!/usr/bin/env bash
set -euo pipefail

# Timestamped compressed PostgreSQL metadata backup with integrity check and 14-day retention.
# Example cron: 0 3 * * * /opt/xenderneo/scripts/backup-postgres.sh

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER="${PG_CONTAINER:-xenderneo-postgres-prod}"
DB_NAME="${POSTGRES_DB:-xenderneo}"
DB_USER="${POSTGRES_USER:-xenderneo}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/xenderneo-${STAMP}.sql.gz"
TMP="${OUT}.tmp"

echo "Backing up PostgreSQL database '$DB_NAME' -> $OUT"
# Note: Never pass -t to docker exec in backups (breaks cron and corrupts dumps with CRLF)
if ! docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" | gzip -9 > "$TMP"; then
  rm -f "$TMP"
  echo "ERROR: pg_dump failed." >&2
  exit 1
fi

if ! gzip -t "$TMP" || [ ! -s "$TMP" ]; then
  rm -f "$TMP"
  echo "ERROR: Backup archive verification failed." >&2
  exit 1
fi

mv "$TMP" "$OUT"
find "$BACKUP_DIR" -name "xenderneo-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
echo "Backup verified and complete: $(du -h "$OUT" | cut -f1)"
