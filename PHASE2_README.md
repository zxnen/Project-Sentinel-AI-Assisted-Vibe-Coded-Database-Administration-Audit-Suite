# Project Sentinel — Phase 2 README

**Course:** COMP 018 - Database Administration (Prof. Ryan P. Villalon),
PUP Unisan. Phase 2 is 60% of the grade. Final defense: 12 minutes —
0–5 demo, 5–8 AI Audit overview, 8–12 live incident drill.

Phase 2 builds on the Phase 1 schema/RBAC (`sql/01_schema_rbac.sql`, 10
tables, roles `dba_admin` / `app_readwrite` / `audit_readonly`) and ETL
(`sql/02_etl_ingest.sql`). It adds the four Session 3 functions below.
Audit triggers and masking were tested live on PostgreSQL 16.15
(2026-11-28, 14 checks each) and re-verified applying cleanly on
PostgreSQL 16.2 on 2026-12-09 (6 compliance views; masked output e.g.
PhilSys `XXX-XX-0001`, email `c***@example.ph`; audit trigger recorded
a department UPDATE with `login_user` / `effective_role` /
`identity_status`). Performance and backup/restore were measured live
on 2026-12-09 in a local PostgreSQL 16.2 sandbox: Q1 cost −93.64%,
Q2 cost −97.74% (synthetic 100k-row seed), and a logical-dump restore
in 81 s with counts matching source. Those are local-sandbox figures,
not Supabase production timings — state them that way.

## What Phase 2 contains

### 1. Automated Backup & PITR — `backups/`
Backup routine plus a documented restore test, so a data-loss incident
can be recovered to a known point instead of rebuilt by hand.
- `backups/backup_routine.sh` — scheduled backup entry point (full backup,
  with differential/incremental strategy per the guide).
- `backups/restore_test.md` — restore procedure and restore-test record.
- Measured 2026-12-09 (local PostgreSQL 16.2): 88 MB dump in 37 s with
  SHA-256 checksum; restore into a fresh database in **81 s**, counts
  matching source. PITR/WAL path documented, not exercised in that
  drill.
- Defense link: **Drill A** — restore within 3 minutes. Practice the exact
  commands in `restore_test.md` before the defense; do not improvise them.

### 2. Query Optimization — `sql/05_performance.sql`, `docs/performance_report.pdf`
At least two unoptimized multi-table JOINs, baselined with
`EXPLAIN ANALYZE`, then improved with composite/covering indexes against
the guide's >50% cost-reduction target.
- `sql/05_performance.sql` — baseline queries + index definitions.
- `docs/performance_report.pdf` — before/after `EXPLAIN ANALYZE` evidence.
- Measured 2026-12-09 (PostgreSQL 16.2, local sandbox, synthetic 100k
  seed, median of 3): Q1 cost 5,352.58 → 340.40 (**−93.64%**, ~22×
  faster), Q2 cost 6,048.13 → 136.61 (**−97.74%**, ~74× faster). Both
  beat the > 50% target.
- Defense link: **Drill B** — diagnose a 100k-row bottleneck live and fix
  it with an index. Quote the measured numbers above / in the report.

### 3. Audit Triggers & Concurrency — `sql/03_triggers_audit.sql`
Append-only audit trail over the operational tables, plus a runnable
concurrency comparison.
- 9 audit triggers (one per operational table, INSERT/UPDATE/DELETE)
  writing `table_name`, action type, old/new values, actor, and timestamp
  to `system_audit_logs`.
- Identity split (the Defect 02 fix): `log_audit_change()` is
  `SECURITY INVOKER` and captures `login_user`, `effective_role`, and the
  `sentinel.app_user` claim in the caller's context; `write_audit_row()`
  is `SECURITY DEFINER` (owned by `dba_admin`) and performs the insert
  with guards — refuses direct calls, rejects a mismatched claimed
  session, re-validates the app actor against active `staff` emails.
  `identity_status` (`NO_APP_ACTOR` / `VERIFIED` / `UNVERIFIED_ACTOR`)
  states how much each row's app attribution can be trusted.
- Guards: a citizen with a live permit cannot be deleted; an APPROVED
  permit number cannot be changed; no-op UPDATEs create no audit row.
- Concurrency: READ COMMITTED vs REPEATABLE READ, runnable via
  `tests/03_concurrency_test.py` (two real connections). Recommendation:
  READ COMMITTED for day-to-day writes, REPEATABLE READ for money writes
  (`fee_amount`, `penalty_amount`), app catches error 40001 and retries.
- Evidence: `docs/03_triggers_audit_TEST_REPORT.md` — live-tested
  2026-11-28 on PostgreSQL 16.15, 14 v2 checks passed.

### 4. Compliance & Masking — `sql/04_views_masking.sql`
Reporting-safe views so dashboards, reports, and exports never expose raw
PII.
- 6 compliance views (citizen, staff, department, business, permit,
  audit log) + masking functions: email `j***@domain`, phone/ID last 4
  digits only (national ID as `XXX-XX-9012`), DOB reduced to birth year,
  street reduced to barangay + city, salary/capital shown as bands,
  audit JSONB scrubbed, client IP reduced to its network, `query_text`
  dropped. No view uses `SELECT *`.
- SHA-256 hashes for PhilSys ID and TIN with verify functions
  (`verify_citizen_philsys`, `verify_business_tin`); hashes stay in sync
  when the underlying value changes.
- Evidence: `docs/04_views_masking_TEST_REPORT.md` — live-tested
  2026-11-28 on PostgreSQL 16.15, 14 checks passed, including a leakage
  check and re-run idempotency.

## File map

```text
AI_AUDIT.md                  Zero-Blind-Trust defect log (Defects 01–04)
PHASE2_README.md             this file
DEFENSE_CHEAT_SHEET.md       1-page speaker script + Q&A
Project-Sentinel-Phase2-PPT.pptx
sql/
  01_schema_rbac.sql         Phase 1: schema, roles, least-privilege grants
  02_etl_ingest.sql          Phase 1: ETL ingest
  03_triggers_audit.sql      Phase 2: audit triggers, guards, concurrency
  04_views_masking.sql       Phase 2: compliance views, masking, hashing
  05_performance.sql         Phase 2: JOIN baselines + composite/covering indexes
backups/
  backup_routine.sh          Phase 2: automated backup routine
  restore_test.md            Phase 2: restore procedure / Drill A record
docs/
  03_triggers_audit_TEST_REPORT.md
  04_views_masking_TEST_REPORT.md
  performance_report.pdf     Phase 2: before/after EXPLAIN ANALYZE report
tests/
  03_concurrency_test.py     runnable READ COMMITTED vs REPEATABLE READ race
```

## Run order

Prerequisite: PostgreSQL 15+ (Phase 2 SQL was live-tested on 16.15).
Use a scratch/demo database, not a production one. Load with
`ON_ERROR_STOP=1` so a failure stops the run instead of half-applying.

```bash
psql -v ON_ERROR_STOP=1 -d <db> -f sql/01_schema_rbac.sql
psql -v ON_ERROR_STOP=1 -d <db> -f sql/02_etl_ingest.sql
psql -v ON_ERROR_STOP=1 -d <db> -f sql/03_triggers_audit.sql
psql -v ON_ERROR_STOP=1 -d <db> -f sql/04_views_masking.sql
psql -v ON_ERROR_STOP=1 -d <db> -f sql/05_performance.sql
```

Notes:
- Order matters: 03 and 04 build on the tables/roles from 01; 05 indexes
  the tables/views created by 01–04.
- `04_views_masking.sql` is re-runnable (verified: second run exits 0, no
  data lost).
- Concurrency demo (after 01 + 03 are loaded):
  `sudo -u postgres python3 tests/03_concurrency_test.py [PERMIT_NUMBER]`
- Backup/restore: follow `backups/restore_test.md` exactly; the routine
  entry point is `backups/backup_routine.sh`.

## How to demo it in the 12-minute defense

### Minutes 0–5 — Full demo (one pass, no detours)
1. **Audit triggers (03):** INSERT → UPDATE → DELETE a department; show
   the 3 audit rows with old/new values (budget 100000 → 150000 in the
   test). Then make a change as `app_readwrite` and show the row recorded
   as `app_readwrite`, not `dba_admin`. If time allows, show one guard:
   deleting a citizen with a live permit is refused.
2. **Masking (04):** SELECT the citizen compliance view — PhilSys
   `XXX-XX-9012`, email `j***@gmail.com`, phone `***-***-4567`, birth
   year only. State the leakage check passed.
3. **Performance (05):** show one JOIN's before/after `EXPLAIN ANALYZE`
   from `docs/performance_report.pdf` and the index that changed it.
   Measured: Q1 −93.64% cost, Q2 −97.74% cost (local PG 16.2, 100k
   synthetic seed).
4. **Backup (backups/):** show the routine and the restore-test record:
   88 MB dump, checksum verified, restored in 81 s with matching
   counts; RPO as of dump time on the logical path.

### Minutes 5–8 — AI Audit overview
Use the script at the end of `AI_AUDIT.md`: Defect 02 (every actor logged
as `dba_admin`) → Defect 04 (masked views, raw table still readable) →
Defect 03 (mask took characters, not digits) → Zero-Blind-Trust close.
Defect 01 (Phase 1 `GRANT ALL` / cascade delete) is the backup example if
asked for another.

### Minutes 8–12 — Live incident drill (whichever is drawn)
- **Drill A — data loss:** restore from backup within 3 minutes,
  following `backups/restore_test.md` step for step. Narrate: what was
  lost, which backup you are restoring, how you verify row counts/audit
  log after restore.
- **Drill B — 100k bottleneck:** run `EXPLAIN ANALYZE` on the slow JOIN,
  point at the wide Phase 1 index scan + Sort / high cost (measured
  before-costs: Q1 5,352.58, Q2 6,048.13), add the composite/covering
  index live, re-run and show the new plan and cost. Narrate the
  diagnosis before touching anything: plan first, index second, re-measure
  third.

## Honest limits (state these before you are asked)

- **Shared app login:** with one `app_readwrite` login, the database
  cannot prove *which* app user a `sentinel.app_user` claim belongs to.
  `application_user` is evidence, not proof; the unspoofable `login_user`
  is on the same row so a mismatch is visible. Real fix: per-user database
  logins or Supabase Auth JWTs. (Defect 02 residual risk.)
- **Raw PII still readable by the app role:** `app_readwrite` retains
  Phase 1 base-table SELECT, so the masking views protect dashboards,
  reports, exports, and `audit_readonly` — not a login with direct SQL
  access. Closing it means revoking base-table SELECT and routing the app
  through the views with a separate write path. (Defect 04, open.)
- **Hashed + masked, not encrypted at rest:** PhilSys ID and TIN are
  SHA-256 hashed for verification and masked in every reporting view, but
  `philsys_id` and `tin_number` are still stored in plain text by 01.
- **Performance/backup figures are local-sandbox measurements:**
  synthetic 100k-row seed on PostgreSQL 16.2, not Supabase production.
  The PITR base-backup + WAL path is documented but was not exercised
  in the 2026-12-09 drill (logical dump only, RPO as of dump time) —
  say so plainly if asked.
- **Audit log trust boundary:** the audit log is append-only for everyone
  except `dba_admin`; triggers write through `SECURITY DEFINER`, not a
  direct grant, and `app_readwrite` cannot INSERT into
  `system_audit_logs` directly (verified).
