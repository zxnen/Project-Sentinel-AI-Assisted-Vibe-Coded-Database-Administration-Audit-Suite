#!/usr/bin/env bash
# ==============================================================================
# PROJECT SENTINEL: Restore CLI (Phase 2 - Backup & PITR)
# Course: COMP 018 - Database Administration | PUP Unisan Campus
#
# Restores a pg_dump custom-format archive made by backup_routine.sh.
# SAFETY: refuses to overwrite anything without an explicit --yes flag or
# typing RESTORE at the prompt. The target must be named explicitly
# (--target-url / TARGET_DATABASE_URL / --dbname); it never silently
# defaults to the production DATABASE_URL.
#
# USAGE:
#   ./restore.sh --list backups/sentinel_backup_<TIMESTAMP>.dump
#   ./restore.sh --dbname sentinel_restore_test backups/sentinel_backup_<TS>.dump
#   TARGET_DATABASE_URL=postgresql://... ./restore.sh --yes <backup.dump>
#   ./restore.sh --pitr-help     # print the PITR (base backup + WAL) steps
#
# OPTIONS:
#   --yes / --force   skip the confirmation prompt (for the timed drill)
#   --no-clean        do not DROP existing objects first (empty target DB)
#   --list            verify checksum + list archive contents, restore nothing
#
# NOTE: a logical dump restores to the moment the dump was taken. Restoring
# to an arbitrary moment (true PITR) needs a physical base backup + WAL
# archive on a self-hosted/local PostgreSQL - see --pitr-help. On Supabase,
# PITR is a managed platform feature, not something this script can drive.
# ==============================================================================
set -euo pipefail
umask 077

usage() { sed -n '2,27p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

pitr_help() {
  cat <<'EOF'
PITR: base backup + WAL replay (self-hosted/local PostgreSQL only)
------------------------------------------------------------------
Before the incident (server postgresql.conf):
  wal_level = replica
  archive_mode = on
  archive_command = 'test ! -f /path/to/wal_archive/%f && cp %p /path/to/wal_archive/%f'
  Then take a base backup:  ./backup_routine.sh --basebackup

Recovery:
  1. Stop PostgreSQL. Move the damaged data directory aside (do not delete).
  2. Unpack the base backup into a fresh data directory; fix ownership
     (postgres:postgres) and permissions (0700).
  3. In postgresql.auto.conf (or postgresql.conf) set:
       restore_command = 'cp /path/to/wal_archive/%f %p'
       recovery_target_time = 'YYYY-MM-DD HH:MM:SS'   # just BEFORE the damage
       recovery_target_action = 'promote'
  4. Create an empty recovery.signal file in the data directory.
  5. Start PostgreSQL; it replays WAL up to the target time, then promotes.
  6. Verify row counts / constraints (see restore_test.md), then take a
     fresh full backup immediately - the old WAL timeline is closed.
EOF
}

ASSUME_YES=0; CLEAN=1; LIST_ONLY=0; TARGET_URL=""; TARGET_DB=""; BACKUP_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --yes|--force) ASSUME_YES=1; shift ;;
    --no-clean)    CLEAN=0; shift ;;
    --list)        LIST_ONLY=1; shift ;;
    --pitr-help)   pitr_help; exit 0 ;;
    --target-url)  [ $# -ge 2 ] || { echo "ERROR: --target-url needs a value" >&2; exit 2; }
                   TARGET_URL="$2"; shift 2 ;;
    --dbname)      [ $# -ge 2 ] || { echo "ERROR: --dbname needs a value" >&2; exit 2; }
                   TARGET_DB="$2"; shift 2 ;;
    -h|--help)     usage; exit 0 ;;
    -*)            echo "ERROR: unknown option: $1 (try --help)" >&2; exit 2 ;;
    *)             [ -z "$BACKUP_FILE" ] || { echo "ERROR: one backup file only" >&2; exit 2; }
                   BACKUP_FILE="$1"; shift ;;
  esac
done

die() { echo "ERROR: $*" >&2; exit 1; }
[ -n "$BACKUP_FILE" ] || { usage >&2; die "No backup file given."; }
[ -f "$BACKUP_FILE" ] || die "Backup file not found: $BACKUP_FILE"
command -v pg_restore >/dev/null 2>&1 || die "pg_restore not found in PATH."

# --- Integrity first: checksum (if present), then archive readability ---------
if [ -f "${BACKUP_FILE}.sha256" ]; then
  echo "Verifying SHA-256 checksum..."
  if command -v sha256sum >/dev/null 2>&1; then
    ( cd "$(dirname "$BACKUP_FILE")" && sha256sum -c "$(basename "$BACKUP_FILE").sha256" ) \
      || die "Checksum mismatch - archive is corrupt. Do not restore it."
  elif command -v shasum >/dev/null 2>&1; then
    ( cd "$(dirname "$BACKUP_FILE")" && shasum -a 256 -c "$(basename "$BACKUP_FILE").sha256" ) \
      || die "Checksum mismatch - archive is corrupt. Do not restore it."
  else
    echo "WARNING: no sha256 tool found; checksum not verified." >&2
  fi
else
  echo "WARNING: no .sha256 file beside the archive; checksum not verified." >&2
fi
pg_restore --list "$BACKUP_FILE" >/dev/null || die "Archive is not readable by pg_restore."

if [ "$LIST_ONLY" -eq 1 ]; then
  pg_restore --list "$BACKUP_FILE"
  echo "OK: archive verified, nothing restored (--list)."
  exit 0
fi

# --- Explicit target only; never fall back to production DATABASE_URL ---------
TARGET_URL="${TARGET_URL:-${TARGET_DATABASE_URL:-}}"
if [ -n "$TARGET_URL" ]; then
  TARGET_DESC="$(printf '%s' "$TARGET_URL" | sed -E 's#://[^@/]*@#://***@#')"
  DB_ARGS=(--dbname="$TARGET_URL")
elif [ -n "$TARGET_DB" ]; then
  TARGET_DESC="database '${TARGET_DB}' on ${PGHOST:-localhost}:${PGPORT:-5432} as ${PGUSER:-$USER}"
  DB_ARGS=(--dbname="$TARGET_DB")   # host/user/password from PG* environment
else
  die "No restore target. Pass --dbname NAME or --target-url URL (or set TARGET_DATABASE_URL). Refusing to guess."
fi

echo "================================================================"
echo "RESTORE: $(basename "$BACKUP_FILE")"
echo "TARGET : ${TARGET_DESC}"
echo "MODE   : $([ "$CLEAN" -eq 1 ] && echo 'overwrite (--clean --if-exists: existing objects are DROPPED)' || echo 'no-clean (existing objects kept; conflicts will error)')"
echo "================================================================"

if [ "$ASSUME_YES" -ne 1 ]; then
  if [ ! -t 0 ]; then
    die "Not a terminal and no --yes flag: refusing to overwrite without explicit confirmation."
  fi
  printf 'Type RESTORE to overwrite the target, anything else to abort: '
  read -r answer
  [ "$answer" = "RESTORE" ] || die "Aborted by operator. Nothing was changed."
fi

RESTORE_ARGS=(--no-owner --no-privileges --exit-on-error)
[ "$CLEAN" -eq 1 ] && RESTORE_ARGS+=(--clean --if-exists)

echo "Restoring..."
pg_restore "${RESTORE_ARGS[@]}" "${DB_ARGS[@]}" "$BACKUP_FILE" \
  || die "pg_restore failed. Target may be partially restored; re-run with --clean or restore into a fresh database."

echo "SUCCESS: restore complete. Verify before trusting it, e.g.:"
echo "  psql \"<target>\" -c \"SELECT count(*) FROM public.business_permits;\""
echo "  psql \"<target>\" -c \"SELECT * FROM check_zero_orphan_records();\""
echo "Full checklist: restore_test.md"
