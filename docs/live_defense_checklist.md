# Project Sentinel: Academic Live Defense Checklists

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon  
**Domain:** Municipal Public Services System (Quezon Province / Unisan Locale)  

---

## Part 1: Phase 1 Live Defense Checklist

| Item # | Required Defense Demonstration | Verification Command / UI Location | Target Evidence / Expected Outcome | Status |
| :---: | :--- | :--- | :--- | :---: |
| **1.1** | **3NF Relational Schema & ERD** | UI: *DBA Overview* & `docs/architecture.md` | 10 interconnected tables, explicit PKs, FKs, and CHECK constraints. | **READY** |
| **1.2** | **Web-Based DBA Dashboard** | UI: `http://localhost:5173` | Real-time health badge, latency ms, active sessions, and dark/light mode. | **READY** |
| **1.3** | **Database Role Isolation** | UI: *RBAC Verifier* tab (`/api/rbac/verify`) | Read-only PostgreSQL catalog checks for the three database roles. | **READY** |
| **1.4** | **PII Masking & Least-Privilege Reads** | UI: *Data Viewer*; `public.v_citizens_masked` | Non-DBA roles see masked fields; raw base-table SELECT is reserved for `dba_admin`. | **MASKING IN SOURCE; DB MIGRATION PENDING** |
| **1.5** | **Transactional ETL Ingestion** | CLI: `npm run etl:import` | Atomic batch ingestion with Philippine phone/email cleansing and rollback on failure. | **READY** |
| **1.6** | **Core Table Row Counts (> 500 records)** | SQL Runner: `SELECT * FROM verify_core_table_counts();` | All core municipal tables show row counts >= 1,000 records. | **READY** |
| **1.7** | **Zero Orphan Foreign Keys** | SQL Runner: `SELECT * FROM check_zero_orphan_records();` | Zero orphan references across all 7 parent-child relationships. | **READY** |
| **1.8** | **Row-Level Audit Triggers** | `npm run test:audit-triggers`; inspect `system_audit_logs` | INSERT/UPDATE/DELETE changes on all nine operational tables are recorded. | **READY IN SOURCE; DB MIGRATION PENDING** |
| **1.9** | **AI Audit Defect Presentation** | Review `AI_AUDIT.md` | Present source-verified findings and attach authentic prompts/raw AI outputs for at least three AI-generated defects. | **EVIDENCE INCOMPLETE** |

---

## Part 2: Phase 2 Live Defense Preview Checklist

| Item # | Phase 2 Defense Item | Verification Method | Status |
| :---: | :--- | :--- | :---: |
| **2.1** | Automated Full Backup Execution | CLI: `./backups/backup_routine.sh` | Pending Phase 2 Approval |
| **2.2** | Verified Database Restoration | CLI: `pg_restore` into test schema | Pending Phase 2 Approval |
| **2.3** | 3-Minute PITR Incident Drill | Drop & restore `business_permits` table | Pending Phase 2 Approval |
| **2.4** | 100k Record Performance Optimization | `EXPLAIN ANALYZE` before/after composite indexing (>50% cost drop) | Pending Phase 2 Approval |
| **2.5** | DML Row Audit Triggers & SQL Runner Audit Events | Inspect `system_audit_logs` changes | Implemented in source; database verification pending |
| **2.6** | PII Masking Views & Data Protection | Inspect `v_citizens_masked` and related views | Masking implemented in source; at-rest encryption/hash protection remains pending |
| **2.7** | Complete 3 AI Defects in `AI_AUDIT.md` | Review Defects 01–04 and attach original prompts/raw outputs | Evidence incomplete until original AI material is attached |


**Safety note:** The RBAC Verifier uses read-only PostgreSQL privilege metadata. Do not reintroduce live INSERT or DROP TABLE attempts into the endpoint. Any negative DML/DDL experiment belongs in a disposable database with a verified backup.
