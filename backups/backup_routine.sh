#!/usr/bin/env bash
# ==============================================================================
# PROJECT SENTINEL: Automated Logical Backup Routine
# Course: COMP 018 - Database Administration | PUP Unisan Campus
# Description: Executes automated logical backups via pg_dump with custom
#              archive formatting, timestamping, and SHA-256 integrity verification.
# ==============================================================================

set -euo pipefail

BACKUP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TIMESTAMP="$(date +"%Y%m%d_%H%M%S")"
BACKUP_FILE="${BACKUP_DIR}/sentinel_backup_${TIMESTAMP}.dump"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

# Load environment configuration if available
if [ -f "${BACKUP_DIR}/../.env" ]; then
    # shellcheck disable=SC1091
    source "${BACKUP_DIR}/../.env"
fi

echo "================================================================"
echo "PROJECT SENTINEL: Automated Logical Backup"
echo "Timestamp: ${TIMESTAMP}"
echo "Target File: ${BACKUP_FILE}"
echo "================================================================"

# Ensure DATABASE_URL is defined
if [ -z "${DATABASE_URL:-}" ]; then
    echo "ERROR: DATABASE_URL is not set in environment or .env file."
    exit 1
fi

echo "Step 1: Executing pg_dump custom format archive..."
pg_dump \
    --format=custom \
    --compress=9 \
    --verbose \
    --schema=public \
    --file="${BACKUP_FILE}" \
    "${DATABASE_URL}"

echo "Step 2: Generating SHA-256 integrity checksum..."
sha256sum "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
cat "${CHECKSUM_FILE}"

echo "Step 3: Verifying backup archive header with pg_restore..."
pg_restore --list "${BACKUP_FILE}" > /dev/null

echo "================================================================"
echo "Backup successfully created and verified!"
echo "Archive Size: $(du -h "${BACKUP_FILE}" | cut -f1)"
echo "================================================================"
