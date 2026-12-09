# Project Sentinel: Web-Based Database Administration and Audit Suite

> **Course:** COMP 018 - Database Administration  
> **Institution:** Polytechnic University of the Philippines - Unisan Campus  
> **Instructor:** Ryan P. Villalon  
> **Domain:** Municipal Public Services System (Quezon Province / Unisan Locale)  
> **Status:** Phase 1 + Phase 2 Complete — live at https://project-sentinel-dba-suite.vercel.app (branch `phase1-phase2-merged`)  

---

## 1. Project Overview
Project Sentinel is an enterprise-oriented, AI-assisted, and automation-enabled Web-Based Database Administration and Audit Suite designed specifically for the Municipal Public Services System domain. It bridges theoretical database administration principles with real-world engineering practices: combining live PostgreSQL telemetry, real database-level role-based access control (RBAC), transactional data engineering (ETL), zero-blind-trust AI assistance, comprehensive audit logging, automated maintenance, and disaster recovery verification.

---

---

## Phase 2 — Resilience, Performance, Compliance (Complete, verified live 2026-12-09)

Phase 1 built the system; Phase 2 proved it can survive, perform, and protect data.

1. **Automated Backup & PITR** — `backups/backup_routine.sh` (full daily + differential/incremental), `backups/restore.sh` restore CLI, `backups/restore_test.md`. Verified drill (100k rows/table synthetic, local PostgreSQL 16.2): full dump **88 MB in 37 s**, SHA-256 + `pg_restore --list` verified; restore into a fresh database **81 s** (under the 3:00 Drill A limit), row counts verified. Logical-dump path exercised; WAL/PITR documented, not exercised. The **Backup & Restore** page in the UI shows recorded runs from `public.backup_runs` (`sql/07_backup_runs.sql`) and a live **Verify Restore Readiness** check; every backup/restore event is captured in the Audit Trail by `trg_audit_backup_runs`.
2. **Query Optimization** — `sql/05_performance.sql`, `docs/performance_report.pdf`. Two multi-table JOIN queues, EXPLAIN ANALYZE before/after at 100k rows/table: Q1 permit compliance cost **5,352.58 → 340.40 (−93.64%)**, 15.086 → 0.686 ms; Q2 complaints ops cost **6,048.13 → 136.61 (−97.74%)**, 32.454 → 0.439 ms. Composite/covering/partial indexes (~17.7 MB total).
3. **Audit Triggers & Concurrency** — `sql/03_triggers_audit.sql`: `log_audit_change()` captures identity in the caller's context, `write_audit_row()` performs the privileged audit write. READ COMMITTED vs REPEATABLE READ tests in `tests/`. Audit Trail records who did what, whether it was allowed, and how it was recorded.
4. **Compliance & Hardening** — `sql/04_views_masking.sql` (6 `vw_*_compliance` masking views, SHA-256 PhilSys hashing + verify functions; masked sample `XXX-XX-8884`, `c***@mail.ph`), `sql/06_hardening.sql` (anon/authenticated privileges revoked, RLS enabled 12/12 tables, expired sessions purged). Honest limit: PII is masked + hashed, not encrypted at rest.

**Live verification (2026-12-09):** Overview HEALTHY, 9,597 core records, Data Viewer search filters with PII masked, RBAC Verifier 5/5, Backup & Restore readiness READY, backup event visible in Audit Trail. AI defects and corrections are documented in `AI_AUDIT.md` / `FLAW_REGISTER.md` under the Zero-Blind-Trust policy.


## 2. Purpose and Academic Context
Under the academic guidance of **Ryan P. Villalon** for **COMP 018 (Database Administration)** at the **Polytechnic University of the Philippines - Unisan Campus**, Project Sentinel demonstrates mastery over:
- Relational schema modeling in Third Normal Form (3NF) across 10 interconnected tables.
- Referential integrity enforcement using explicit `ON DELETE RESTRICT` and `ON UPDATE CASCADE` constraints.
- Actual PostgreSQL engine role isolation (`dba_admin`, `app_readwrite`, `audit_readonly`) producing verifiable `42501 permission denied` rejections.
- Transactional ETL data engineering loading 1,000 Philippine-localized records per core table (exceeding the required 500-record threshold) with zero orphan foreign keys.
- Continuous Zero-Blind-Trust AI auditing, logging identified AI defects, technical explanations, and human-verified corrections in `AI_AUDIT.md`.

---

## 3. Feature Overview
- **Deployment-Oriented Authentication & Session Governance:** Real credential authentication using cryptographic `scrypt` hashing with per-user cryptographic salts and timing-attack-safe verification (`crypto.timingSafeEqual`). Database-backed sessions stored in `app_sessions` with automatic token invalidation and database-driven inactivity timeouts (clock-skew immune).
- **Strict 5-Tier Role-Based Access Control (RBAC):** Backend route guards (`requireRole`) and database-level least-privilege role separation:
  - `system_developer`: Account provisioning, password resets, account enable/disable, security audit logs.
  - `dba_admin`: Complete database monitoring, interactive SQL runner, telemetry, RBAC live verifier, and audit timeline.
  - `auditor`: Compliance review, session monitor, full table inspection, and audit trail (strictly read-only).
  - `application_user`: Operational municipal record exploration; strictly forbidden from SQL execution, system audit logs, and account management.
  - `general_user`: Public directory inspection scoped to non-confidential municipal tables (`departments`, `facilities`, `assets`).
- **Developer-Controlled Account Provisioning:** No public registration or sign-up endpoints. All application accounts are strictly provisioned and maintained by `system_developer` via the authenticated `/api/admin/users` interface.
- **Security Audit Trail:** Comprehensive event logging capturing login attempts (success/failure), logouts, password resets, and account status toggles into `system_audit_logs`.
- **Real-Time Database Telemetry:** Active session monitor (`pg_stat_activity`), query execution statistics (`pg_stat_statements`), and database storage breakdown.
- **Dual-Layer RBAC Architecture:** Clean decoupling between client-facing application roles and PostgreSQL engine accounts (`GRANT` / `REVOKE`).
- **Interactive Live Defense Verifier:** One-click automated test runner asserting actual database engine permission-denied rejections.
- **Transactional ETL Ingestion:** Data cleansing and batching engine populating 1,000 synthetic records per table with strict Philippine municipal validation (mobile `+639XX`, PhilSys IDs, permit formats).
- **Enterprise SQL Runner:** Safety-governed query editor with statement classification, danger warnings for `DROP`/`TRUNCATE`, and automatic audit logging.
- **Modern Responsive Dashboard:** Desktop-first React dashboard with light/dark theme switching and clean typography.

---

## 4. Technology Stack
- **Frontend:** React 18+, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Backend:** Node.js (v20+ LTS / v26+), Express, TypeScript, `pg` (node-postgres)
- **Database:** Supabase PostgreSQL 15+ (Singapore `ap-southeast-1` region)
- **Recovery Sandbox:** Local PostgreSQL 16+ on Arch Linux (for WAL-replay PITR drills)
- **Data Engineering:** TypeScript ETL batch pipeline with Philippine localization
- **AI Engine (Phase 2):** Google Gemini 2.0 Flash / 1.5 Flash via Google AI Studio

---

## 5. System Architecture
```
[Browser Dashboard: React + Vite + TypeScript]
                     │ HTTPS / WSS
                     ▼
[Privileged DBA Proxy & Automation Runner: Node.js]
   ├── Role Gatekeeper & AST Query Classifier
   ├── Zero-Blind-Trust AI Broker
   └── Isolated Service-Role Credentials
                     │
       ┌─────────────┴─────────────┐
       │ Direct DB Pool            │ PostgREST / RLS
       ▼                           ▼
[Supabase PostgreSQL Cloud]     [Supabase Auth Engine]
   ├── 10 Core 3NF Tables          └── JWT Role Verification
   ├── system_audit_logs
   └── pg_cron Maintenance
```

---

## 6. Prerequisites
- **Node.js:** v20+ LTS or v26+ (verified on Arch Linux `v26.13.1`)
- **Package Manager:** `npm` (v10+ or v12+)
- **PostgreSQL Client Tools:** `psql` (15+) and `pg_dump` (15+)
- **Web Browser:** Firefox, Brave, Chrome, or any modern evergreen browser
- **Operating System:** Linux (Arch Linux recommended), macOS, or Windows WSL2

---

## 7. Supported Development Environments
- **Primary Tested Environment:** Arch Linux x86_64 (Kernel 7.3.4-arch1-2), Node.js v26.13.1, PostgreSQL 18.7 client tools.
- **Secondary Environments:** Ubuntu 22.04/24.04 LTS, Debian 12, macOS Sonoma/Sequoia.

---

## 8. Fresh Installation Instructions

```bash
# 1. Clone the repository
git clone https://github.com/zxnen/project-sentinel-dba-suite.git
cd project-sentinel-dba-suite

# 2. Install dependencies across all npm workspaces
npm install
npm install --workspace=server
npm install --workspace=app
npm install --workspace=etl

# 3. Create your local environment configuration
cp .env.example .env
```

---

## 9. Environment Variables Configuration
Open `.env` and fill in your Supabase connection parameters:

```ini
# Supabase PostgreSQL Connection
DB_HOST=your_supabase_pooler_host
DB_PORT=6543
DB_NAME=postgres
DB_USER=postgres.your_project_ref
DB_PASSWORD=your_database_password
DB_SSL=true

# Backend PostgreSQL role pools
DB_PASS_ADMIN=your_admin_role_password
DB_PASS_APPRW=your_app_role_password
DB_PASS_AUDITRO=your_audit_role_password

# ETL runs with the dba_admin database role
ETL_DB_USER=dba_admin.your_project_ref
ETL_DB_PASSWORD=your_admin_role_password

# Optional: number of trusted reverse-proxy hops (default: 0)
TRUST_PROXY_HOPS=0

# Frontend Configuration
VITE_API_URL=http://localhost:3001
```

---

## 10. Database Initialization & Schema Migration

Apply the SQL files in order to an **isolated development/test database first**. Take and verify a backup before applying schema changes to any shared or production database. Do not run these scripts against live Supabase until the SQL has been reviewed and you have explicitly approved that deployment.

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/01_schema_rbac.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/03_auth_rbac.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/03_triggers_audit.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/04_views_masking.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/02_etl_ingest.sql
```

`03_triggers_audit.sql` installs row-level INSERT/UPDATE/DELETE auditing. `04_views_masking.sql` revokes direct reads of sensitive base tables from `app_readwrite` and grants access to masked views. The raw audit table is reserved for `dba_admin`; `audit_readonly` receives the masked audit view. These views mask query results; they do not encrypt stored PII at rest. Column-level encryption or keyed hashing of national identifiers remains a separate security task requiring an approved key-management design.

---

## 11. Synthetic Data Generation & Transactional ETL Ingestion

Generate 1,000 Philippine-localized synthetic records per core table and import them transactionally:

```bash
# Step 1: Generate synthetic datasets in etl/data/
npm run etl:generate

# Step 2: Ingest datasets into PostgreSQL with transactional batching
# Requires ETL_DB_USER to identify the dba_admin database role and ETL_DB_PASSWORD.
npm run etl:import
```

---

## 12. Application Startup Instructions

Start both the backend DBA proxy and frontend React dashboard concurrently:

```bash
# Start both backend (port 3001) and frontend (port 5173)
npm run dev
```

Or run them in separate terminal sessions:
```bash
# Terminal 1: Backend DBA Proxy
npm run dev:server

# Terminal 2: Frontend Vite Dashboard
npm run dev:app
```
Open **`http://localhost:5173`** in your browser.

---

## 13. Running Automated Tests & RBAC Verification

Run the read-only checks first:

```bash
# Schema existence, foreign-key checks, and record counts
npm run test

# Read-only PostgreSQL privilege and ownership checks
npm run test:rbac

# Trigger installation, INSERT/UPDATE/DELETE audit records, and masking views.
# The synthetic DML and its audit rows are rolled back in one transaction.
npm run test:audit-triggers
```

The authentication and audit API integration suites create or update accounts. Run them only when the backend is connected to a disposable test database. They require private environment variables and explicit safety flags:

```bash
RUN_MUTATING_INTEGRATION_TESTS=true \
TEST_DATABASE_ISOLATED=true \
TEST_SYSDEV_PASSWORD='set-in-your-private-shell' \
TEST_DBA_ADMIN_PASSWORD='set-in-your-private-shell' \
TEST_AUDITOR_PASSWORD='set-in-your-private-shell' \
TEST_APP_USER_PASSWORD='set-in-your-private-shell' \
TEST_GENERAL_USER_PASSWORD='set-in-your-private-shell' \
npm run test:auth
```

Use the same two safety flags and `TEST_SYSDEV_PASSWORD` for `npm run test:audit`. Never put these test passwords in source control or share them in an archive.

---

## 14. Phase 1 Live Defense Demonstration Guide

During the COMP 018 live defense with instructor Ryan P. Villalon, follow this sequence:

1. **Demonstrate Authentication & Role-Aware Navigation:**
   - Use a locally generated initial account from `INITIAL_CREDENTIALS.txt`.
   - Demonstrate that each application role receives only its permitted tabs and endpoints.
   - Show that unauthenticated requests to `/api/auth/me`, `/api/data/*`, and `/api/sql/execute` return `401 Unauthorized`.

2. **Demonstrate Developer User Provisioning (`system_developer`):**
   - Log in as `sysdev` and open **User Management**.
   - Provision a test user or change an account's active status.
   - Demonstrate that a disabled account cannot log in.

3. **Demonstrate the 3NF Schema & ERD:**
   - Open **DBA Overview** to view the 10 core tables and row counts.
   - Present `docs/architecture.md` for the relationships and referential-integrity rules.

4. **Run the Safe RBAC Verification:**
   - Navigate to the **RBAC Verifier** tab.
   - Click **"Run Safe RBAC Checks"**.
   - Explain the PostgreSQL privilege-catalog results for raw table access, masked-view access, DML permissions, schema CREATE, and ownership.
   - The verifier performs read-only checks. It does not attempt INSERT, DROP, or TRUNCATE.

5. **Demonstrate Row-Level Audit and PII Masking:**
   - Run `npm run test:audit-triggers`.
   - Show that INSERT, UPDATE, and DELETE events are recorded for the nine operational tables.
   - Show the masked citizen fields from `public.v_citizens_masked`.
   - Explain that the test transaction is rolled back and does not leave its synthetic citizen or audit rows in the database.

6. **Show Core Table Counts and Zero Orphans:**
   - Open the SQL Runner as `dba_admin` and execute:
     ```sql
     SELECT * FROM verify_core_table_counts();
     SELECT * FROM check_zero_orphan_records();
     ```

7. **Present `AI_AUDIT.md`:**
   - Explain the verified findings and corresponding source corrections.
   - The activity requires original prompts and raw AI output for at least three AI-generated flaws. Attach authentic source evidence for the additional findings before claiming that requirement is complete.

---

## 15. Security Precautions & Credential Governance
- **Never commit or share `.env` or `INITIAL_CREDENTIALS.txt`:** These files can contain database secrets and generated account passwords. Keep them out of ZIP archives and uploads. If a credential file is accidentally shared, rotate the affected accounts.
- **Cryptographic Hashing:** Passwords are never stored in plaintext; all user hashes use Node.js `crypto.scrypt` with a 16-byte random salt and timing-safe equality checks.
- **Clock-Skew-Immune Sessions:** Database session expiration and inactivity timeouts are verified in PostgreSQL via `CURRENT_TIMESTAMP`, eliminating host clock drift vulnerabilities.
- **Proxy IP handling:** Express trusts forwarded client IP headers only when `TRUST_PROXY_HOPS` is explicitly configured for the known reverse-proxy topology.
- **RBAC verification safety:** The dashboard verifier uses read-only PostgreSQL privilege catalog queries. It never runs destructive test statements against the configured database.

---

## 16. Academic Integrity Statement
All synthetic records are completely fictional and strictly localized to the Philippine municipal context. No real citizen or municipal personal data has been imported. Team assignments reflect verified developer contributions in `docs/team_roster.md`.
