# Project Sentinel: Web-Based Database Administration and Audit Suite

> **Course:** COMP 018 - Database Administration  
> **Institution:** Polytechnic University of the Philippines - Unisan Campus  
> **Instructor:** Ryan P. Villalon  
> **Domain:** Municipal Public Services System (Quezon Province / Unisan Locale)  
> **Status:** Phase 1 Complete (Architecture, RBAC, ETL, and Dashboard) | Phase 2 Pending  

---

## 1. Project Overview
Project Sentinel is an enterprise-oriented, AI-assisted, and automation-enabled Web-Based Database Administration and Audit Suite designed specifically for the Municipal Public Services System domain. It bridges theoretical database administration principles with real-world engineering practices: combining live PostgreSQL telemetry, real database-level role-based access control (RBAC), transactional data engineering (ETL), zero-blind-trust AI assistance, comprehensive audit logging, automated maintenance, and disaster recovery verification.

---

## 2. Purpose and Academic Context
Under the academic guidance of **Ryan P. Villalon** for **COMP 018 (Database Administration)** at the **Polytechnic University of the Philippines - Unisan Campus**, Project Sentinel demonstrates mastery over:
- Relational schema modeling in Third Normal Form (3NF) across 10 interconnected tables.
- Referential integrity enforcement using explicit `ON DELETE RESTRICT` and `ON UPDATE CASCADE` constraints.
- Actual PostgreSQL engine role isolation (`dba_admin`, `app_readwrite`, `audit_readonly`) producing verifiable `42501 permission denied` rejections.
- Transactional ETL data engineering loading 1,000 Philippine-localized records per core table (exceeding the required 500-record threshold) with zero orphan foreign keys.
- Continuous Zero-Blind-Trust AI auditing, logging identified AI defects, technical explanations, and human-verified corrections in `AI_AUDIT.md`.

---

## 3. Feature Overview
- **Real-Time Database Telemetry:** Active session monitor (`pg_stat_activity`), query execution statistics (`pg_stat_statements`), and database storage breakdown.
- **Dual-Layer RBAC Architecture:** Clean decoupling between client-facing application roles (JWT) and PostgreSQL database accounts (`GRANT` / `REVOKE`).
- **Interactive Live Defense Verifier:** One-click automated test runner asserting actual database engine permission-denied rejections.
- **Transactional ETL Ingestion:** Data cleansing and batching engine populating 1,000 synthetic records per table with strict Philippine municipal validation (mobile `+639XX`, PhilSys IDs, permit formats).
- **Enterprise SQL Runner:** Safety-governed query editor with statement classification, danger warnings for `DROP`/`TRUNCATE`, and automatic audit logging.
- **Immutable Audit Trail:** Comprehensive event logging capturing DML triggers, DDL events, and privileged DBA operations.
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

# Database Roles for RBAC Demonstration
DB_PASS_ADMIN=your_admin_role_password
DB_PASS_APPRW=your_app_role_password
DB_PASS_AUDITRO=your_audit_role_password

# Frontend Configuration
VITE_API_URL=http://localhost:3001
```

---

## 10. Database Initialization & Schema Migration

Execute the schema migration script against your Supabase project:

```bash
# Apply 3NF schema, constraints, triggers, and roles
psql "$DATABASE_URL" -f sql/01_schema_rbac.sql

# Apply ETL staging utilities and verification views
psql "$DATABASE_URL" -f sql/02_etl_ingest.sql
```

---

## 11. Synthetic Data Generation & Transactional ETL Ingestion

Generate 1,000 Philippine-localized synthetic records per core table and import them transactionally:

```bash
# Step 1: Generate synthetic datasets in etl/data/
npm run etl:generate

# Step 2: Ingest datasets into PostgreSQL with transactional batching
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

Execute the integrity and security assertion test suites:

```bash
# 1. Verify schema existence, zero orphan foreign keys, and row counts
npm run test

# 2. Verify PostgreSQL engine role isolation (42501 permission denied checks)
npm run test:rbac
```

---

## 14. Phase 1 Live Defense Demonstration Guide

During the COMP 018 live defense with instructor Ryan P. Villalon, follow this sequence:

1. **Demonstrate 3NF Schema & ERD:**
   - Open **DBA Overview** tab to view the 10 core tables and row counts.
   - Present `docs/architecture.md` detailing 3NF normal forms and referential integrity.
2. **Execute Live RBAC Isolation Check:**
   - Navigate to the **RBAC Verifier** tab.
   - Click **"Execute RBAC Isolation Tests"**.
   - Show the instructor the real engine assertion: `audit_readonly` attempting `INSERT` raises `ERROR: 42501: permission denied for table citizens`.
   - Show `app_readwrite` attempting `DROP TABLE` raises `ERROR: 42501: must be owner of table complaints`.
3. **Show Core Table Counts & Zero Orphans:**
   - Open the **SQL Runner** tab and execute:
     ```sql
     SELECT * FROM verify_core_table_counts();
     SELECT * FROM check_zero_orphan_records();
     ```
   - Verify all core tables exceed 500 records with 0 orphan foreign key references.
4. **Present AI Defect #1 in `AI_AUDIT.md`:**
   - Present `AI_AUDIT.md` explaining the initial AI defect (catastrophic cascade delete and overly permissive `GRANT ALL`), its technical risk, and the human-verified correction in `sql/01_schema_rbac.sql`.

---

## 15. Security Precautions & Credential Governance
- **Never commit `.env`:** Keep all database credentials and API keys in `.env` (which is strictly ignored by `.gitignore`).
- **Zero Simulation:** All permissions and error codes demonstrated in the suite originate directly from the PostgreSQL engine.

---

## 16. Academic Integrity Statement
All synthetic records are completely fictional and strictly localized to the Philippine municipal context. No real citizen or municipal personal data has been imported. Team assignments reflect verified developer contributions in `docs/team_roster.md`.
