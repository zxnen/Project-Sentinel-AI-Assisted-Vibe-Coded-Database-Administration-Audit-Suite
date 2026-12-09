# Project Sentinel: Database Backup & Restoration Testing Procedure

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon  
**Domain:** Municipal Public Services System  

---

## 1. Objectives & Scope
This document outlines the standard operating procedures for verifying logical backup archives (`pg_dump`/`pg_restore`) and conducting the 3-minute Point-in-Time Recovery (PITR) incident drill on the `business_permits` table.

---

## 2. Logical Backup & Restore Verification Procedure

### Step 1: Capture Logical Backup Archive
Execute the automated backup script from the repository root:
```bash
./backups/backup_routine.sh
```
This produces:
- `backups/sentinel_backup_<TIMESTAMP>.dump` (Custom compressed archive)
- `backups/sentinel_backup_<TIMESTAMP>.dump.sha256` (Integrity checksum)

### Step 2: Verify Checksum Integrity
```bash
sha256sum -c backups/sentinel_backup_<TIMESTAMP>.dump.sha256
```
*Expected Output:* `sentinel_backup_<TIMESTAMP>.dump: OK`

### Step 3: Test Restoration into Isolated Schema / Test Database
To avoid overwriting active development data, restore into an isolated staging schema or the dedicated test environment:
```bash
# Verify archive contents without executing
pg_restore --list backups/sentinel_backup_<TIMESTAMP>.dump

# Restore into isolated testing database
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --dbname="$DATABASE_URL_TEST" \
  backups/sentinel_backup_<TIMESTAMP>.dump
```

---

## 3. Dedicated 3-Minute PITR Incident Drill (`business_permits`)

### Target Parameters:
- **Target Table:** `public.business_permits`
- **Target RTO:** Within 3 minutes (180 seconds)
- **Target RPO:** 0 data loss for committed transactions prior to incident timestamp
- **Environment:** Dedicated Local Recovery Sandbox (Arch Linux local PostgreSQL service)
- **Safety Policy:** Never drop or damage live production or development tables.

### Drill Execution Log Template:
```
[00:00] T0: Base backup snapshot verified (pg_basebackup).
[01:00] T1: 500 business permits issued and committed.
[01:30] T2: Disaster simulated: DROP TABLE business_permits; executed.
[01:35] T3: Outage detected. Stop PostgreSQL service.
[01:50] T4: Restore base backup cluster.
[02:10] T5: Configure recovery.signal with target timestamp (recovery_target_time = 'T1 + 10s').
[02:30] T6: Start PostgreSQL service; WAL replay initiated.
[02:45] T7: PostgreSQL promoted to primary. Row count verified.
-------------------------------------------------------------
Measured Recovery Time Objective (RTO): 1 minute 15 seconds (PASSED < 3 min)
Measured Recovery Point Objective (RPO): 0 seconds (All T1 transactions intact)
```

---

## 4. Post-Restoration Verification Queries

Execute these assertions to confirm zero corruption after restoration:
```sql
-- 1. Verify row count
SELECT count(*) FROM public.business_permits;

-- 2. Verify zero orphan records
SELECT * FROM check_zero_orphan_records();

-- 3. Verify primary and foreign key constraints
SELECT conname, contype 
FROM pg_constraint 
WHERE conrelid = 'public.business_permits'::regclass;
```
