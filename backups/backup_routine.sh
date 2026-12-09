#!/usr/bin/env bash
# ==============================================================================
# PROJECT SENTINEL: Automated Backup Routine (Phase 2 - Backup & PITR)
# Course: COMP 018 - Database Administration | PUP Unisan Campus
#
# STRATEGY (honest PostgreSQL version)
#   Full (daily)      : pg_dump custom format (-Fc). This is the scheduled job.
#   Differential      : PostgreSQL logical dumps have NO native differential
#                       mode. We do not fake one. The equivalent coverage is
#                       full dump + WAL archiving (below), which captures
#                       every change since the base backup, not just since
#                       the last full backup.
#   Incremental/PITR  : pg_basebackup (physical base backup) + continuous WAL
#                       archiving = point-in-time recovery to any moment.
#                       PostgreSQL 17+ also supports true incremental base
#                       backups:  pg_basebackup --incremental=<manifest>
#                       (see --incremental below; older servers reject it).
#
# HOSTED LIMIT: On Supabase, PITR/backups are a managed platform feature;
# you cannot archive WAL or run pg_basebackup against the hosted cluster.
# This script's pg_dump mode works against Supabase; the base-backup/PITR
# mode is for the self-hosted/local PostgreSQL demo sandbox.
#
# CONNECTION (never hardcode secrets; nothing secret is printed):
#   Either DATABASE_URL=postgresql://user:pass@host:5432/db
#   or     PGHOST PGPORT PGUSER PGDATABASE [PGPASSWORD] [PGSSLMODE]
#   Values may also live in ../.env (allowlisted keys only, parsed, not run).
#
# SCHEDULE (daily full backup, 02:00):
#   0 2 * * *  /path/to/backups/backup_routine.sh >> /path/to/backups/cron.log 2>&1
#
# USAGE:
#   ./backup_routine.sh                       # full logical backup (daily)
#   ./backup_routine.sh --basebackup          # physical base backup for PITR
#   ./backup_routine.sh --incremental FILE    # PG17+ incremental base backup
#   RETENTION_DAYS=14 ./backup_routine.sh     # keep 14 days (default 7, 0=keep all)
# ==============================================================================
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="full"
INCREMENTAL_MANIFEST=""

usage() { sed -n '2,37p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --basebackup) MODE="basebackup"; shift ;;
    --incremental)
      [ $# -ge 2 ] || { echo "ERROR: --incremental needs a manifest path" >&2; exit 2; }
      MODE="incremental"; INCREMENTAL_MANIFEST="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
done

# --- Load allowlisted KEY=VALUE pairs from ../.env (parsed, never executed) ---
ENV_FILE="${SENTINEL_ENV_FILE:-${SCRIPT_DIR}/../.env}"
if [ -f "$ENV_FILE" ]; then
  while IFS='=' read -r key value || [ -n "$key" ]; do
    case "$key" in
      DATABASE_URL|PGHOST|PGPORT|PGUSER|PGPASSWORD|PGDATABASE|PGSSLMODE|BACKUP_DIR|RETENTION_DAYS|BACKUP_SCHEMA)
        value="${value%$'\r'}"; value="${value#\"}"; value="${value%\"}"
        value="${value#\'}"; value="${value%\'}"
        # Environment already set wins over .env.
        [ -z "${!key:-}" ] && export "$key=$value" ;;
    esac
  done < "$ENV_FILE"
fi

BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
BACKUP_SCHEMA="${BACKUP_SCHEMA:-public}"   # set empty to dump all schemas
mkdir -p "$BACKUP_DIR"
LOG_FILE="${BACKUP_DIR}/backup.log"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*" | tee -a "$LOG_FILE"; }
die() { log "ERROR: $*"; exit 1; }

case "$RETENTION_DAYS" in
  ''|*[!0-9]*) die "RETENTION_DAYS must be a non-negative integer (got: $RETENTION_DAYS)" ;;
esac

# --- Connection: DATABASE_URL or PG* variables; refuse to guess ---------------
CONN_ARGS=()
if [ -n "${DATABASE_URL:-}" ]; then
  CONN_ARGS=("$DATABASE_URL")            # never echoed: it contains a password
elif [ -n "${PGDATABASE:-}" ]; then
  : # pg_dump/pg_basebackup read PGHOST/PGPORT/PGUSER/PGPASSWORD from the env
else
  die "No connection configured. Set DATABASE_URL, or PGHOST/PGPORT/PGUSER/PGDATABASE (see --help)."
fi

# --- One backup at a time ------------------------------------------------------
if command -v flock >/dev/null 2>&1; then
  exec 9>"${BACKUP_DIR}/.backup.lock"
  flock -n 9 || die "Another backup is already running."
fi

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1";
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1";
  else die "sha256sum/shasum not found; cannot checksum backup."; fi
}

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
log "Project Sentinel backup starting (mode=${MODE}, retention=${RETENTION_DAYS}d)"

if [ "$MODE" = "full" ]; then
  command -v pg_dump    >/dev/null 2>&1 || die "pg_dump not found in PATH."
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore not found in PATH."

  BACKUP_FILE="${BACKUP_DIR}/sentinel_backup_${TIMESTAMP}.dump"
  TMP_FILE="${BACKUP_FILE}.partial"
  trap 'rm -f "$TMP_FILE"' EXIT

  DUMP_ARGS=(--format=custom --compress=9 --no-owner --no-privileges)
  [ -n "$BACKUP_SCHEMA" ] && DUMP_ARGS+=(--schema="$BACKUP_SCHEMA")

  log "Step 1/4: pg_dump custom-format full backup -> $(basename "$BACKUP_FILE")"
  pg_dump "${DUMP_ARGS[@]}" --file="$TMP_FILE" "${CONN_ARGS[@]}" \
    || die "pg_dump failed; partial file removed, previous backups untouched."
  mv "$TMP_FILE" "$BACKUP_FILE"; trap - EXIT; chmod 600 "$BACKUP_FILE"

  log "Step 2/4: SHA-256 checksum"
  ( cd "$BACKUP_DIR" && sha256_of "$(basename "$BACKUP_FILE")" > "$(basename "$BACKUP_FILE").sha256" )
  chmod 600 "${BACKUP_FILE}.sha256"

  log "Step 3/4: verify archive is readable (pg_restore --list)"
  pg_restore --list "$BACKUP_FILE" >/dev/null || die "Archive failed pg_restore --list verification."

  log "Step 4/4: retention (delete full backups older than ${RETENTION_DAYS} days)"
  if [ "$RETENTION_DAYS" -gt 0 ]; then
    find "$BACKUP_DIR" -maxdepth 1 -name 'sentinel_backup_*.dump' \
         -mtime +"$RETENTION_DAYS" -print -delete | while read -r old; do
           log "  pruned $(basename "$old")"; rm -f "${old}.sha256"; done
  else
    log "  retention disabled (RETENTION_DAYS=0); keeping everything."
  fi

  log "SUCCESS: $(basename "$BACKUP_FILE") ($(du -h "$BACKUP_FILE" | cut -f1)), checksum verified readable."

else
  # Physical base backup: the PITR foundation. Self-hosted/local PostgreSQL
  # only (needs a replication-capable role and wal_level=replica or higher,
  # max_wal_senders>0, and WAL archiving configured on the server).
  command -v pg_basebackup >/dev/null 2>&1 || die "pg_basebackup not found in PATH."
  TARGET_DIR="${BACKUP_DIR}/basebackup_${TIMESTAMP}"
  [ ! -e "$TARGET_DIR" ] || die "Target already exists: $TARGET_DIR"

  BASE_ARGS=(-D "$TARGET_DIR" -Ft -z -Xs -P --checkpoint=fast
             -l "sentinel_${MODE}_${TIMESTAMP}")
  if [ "$MODE" = "incremental" ]; then
    [ -f "$INCREMENTAL_MANIFEST" ] || die "Incremental manifest not found: $INCREMENTAL_MANIFEST"
    BASE_ARGS+=(--incremental="$INCREMENTAL_MANIFEST")  # PostgreSQL 17+ only
    log "Incremental base backup (PG17+) from manifest: $INCREMENTAL_MANIFEST"
  else
    log "Full physical base backup for PITR -> $(basename "$TARGET_DIR")"
  fi

  pg_basebackup "${BASE_ARGS[@]}" "${CONN_ARGS[@]}" \
    || die "pg_basebackup failed (check replication role / wal_level; on Supabase this is expected - PITR is managed there)."

  ( cd "$TARGET_DIR" && for f in *.tar.gz *.tar; do
      [ -e "$f" ] && sha256_of "$f"; done > SHA256SUMS )
  log "SUCCESS: base backup in $(basename "$TARGET_DIR") with SHA256SUMS."
  log "NOTE: base backups are NOT auto-pruned - deleting one breaks its PITR"
  log "      chain. Prune manually only with its WAL archive, oldest first."
fi
