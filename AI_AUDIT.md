# Project Sentinel: AI Audit & Zero-Blind-Trust Defect Log (`AI_AUDIT.md`)

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus
**Instructor:** Ryan P. Villalon | **Project:** Project Sentinel - Web-Based DBA Administration and Audit Suite
**Zero-Blind-Trust Policy:** All AI-generated database queries, schemas, permission grants, triggers, and backend code are strictly reviewed, tested in isolated environments, and corrected prior to production application.

> Phase 2 update: Defects 02–04 below were found by live testing on
> PostgreSQL 16.15 on 2026-11-28 (see `docs/03_triggers_audit_TEST_REPORT.md`
> and `docs/04_views_masking_TEST_REPORT.md`). Defect numbering note for
> traceability: the two compliance findings were first logged internally as
> "proposed 04" (national ID mask) and "proposed 05" (raw PII readable by
> the app role); they are renumbered here as Defects 03 and 04 so the log
> is sequential. Query Optimization was measured live on 2026-12-09
> (PostgreSQL 16.2, local sandbox, synthetic 100k-row seed): Q1 cost
> −93.64%, Q2 cost −97.74%, both beyond the guide's > 50% target — see
> `docs/performance_report.md`. No separate AI performance *defect* is
> claimed; the measured finding is recorded at the end of this log.

---

## Audit Summary Tracker

| Defect # | Phase | Category | Description | Status | Verification |
| :---: | :---: | :--- | :--- | :---: | :--- |
| **01** | Phase 1 | **Security & Referential Integrity** | Overly permissive role privileges (`GRANT ALL`), catastrophic cascade delete on citizens/permits, and missing numeric constraints. | **RESOLVED** | Verified via `sql/01_schema_rbac.sql` & SQL test suite |
| **02** | Phase 2 | **Audit Integrity** | Audit trail attributed every change to `dba_admin` because identity was read inside a `SECURITY DEFINER` function. | **RESOLVED** (residual risk documented) | Live test, PostgreSQL 16.15, 2026-11-28; 14 v2 checks — `docs/03_triggers_audit_TEST_REPORT.md` |
| **03** | Phase 2 | **Compliance / Masking** | National ID mask kept the last 4 *characters*, not the last 4 digits, breaking the `XXX-XX-1234` format. (First logged as proposed 04.) | **RESOLVED** | Live test, PostgreSQL 16.15, 2026-11-28; 14 checks — `docs/04_views_masking_TEST_REPORT.md` |
| **04** | Phase 2 | **Compliance / RBAC** | Masking views left raw PII readable by the app role via its Phase 1 base-table SELECT grant. (First logged as proposed 05.) | **DOCUMENTED — residual risk open** | Live test, 2026-11-28; `audit_readonly` denied base `citizens`, `app_readwrite` raw SELECT succeeded |
| — | Phase 2 | **Performance** | 100k Query Optimization: Phase 1 indexes did not match the two queue filter + sort shapes, so both queues probed/sorted all matches to display 100 rows. | **MEASURED / RESOLVED** | Live `EXPLAIN (ANALYZE, BUFFERS)`, PostgreSQL 16.2 local sandbox, 2026-12-09, median of 3: Q1 cost 5,352.58 → 340.40 (−93.64%), Q2 cost 6,048.13 → 136.61 (−97.74%) — `docs/performance_report.md` |

This log records four distinct, non-trivial AI flaws (01–04), meeting the
guide's minimum of three without inventing a performance defect.

---

## AI Defect 01: Overly Permissive Role Privileges & Foreign Key Cascade Hazard

### 1. Major Prompts Used
```text
"Generate a PostgreSQL 15+ relational schema for a Municipal Public Services System with 10 tables:
departments, staff, citizens, businesses, business_permits, complaints, service_requests, facilities,
assets, and system_audit_logs. Also generate 3 database roles: dba_admin, app_readwrite, and audit_readonly
with appropriate grants."
```

### 2. Original Raw AI-Generated Output (Excerpt)
```sql
-- AI-Generated Roles and Grants
CREATE ROLE dba_admin WITH LOGIN PASSWORD 'admin123';
CREATE ROLE app_readwrite WITH LOGIN PASSWORD 'app123';
CREATE ROLE audit_readonly WITH LOGIN PASSWORD 'audit123';

GRANT ALL PRIVILEGES ON DATABASE postgres TO app_readwrite;
GRANT ALL ON SCHEMA public TO app_readwrite;
GRANT ALL ON ALL TABLES IN SCHEMA public TO app_readwrite;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO audit_readonly;

-- AI-Generated Table Excerpt with Cascade Delete
CREATE TABLE citizens (
    citizen_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    contact_number VARCHAR(50),
    email VARCHAR(100),
    created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE business_permits (
    permit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID,
    citizen_id UUID REFERENCES citizens(citizen_id) ON DELETE CASCADE,
    permit_number VARCHAR(50),
    fee_amount NUMERIC,
    status VARCHAR(50),
    issued_date DATE
);
```

### 3. Identified Defects
1. **Critical Privilege Escalation:** `GRANT ALL ON ALL TABLES ... TO app_readwrite;` grants full DDL and destruction privileges (`DROP TABLE`, `TRUNCATE`, `ALTER TABLE`) to standard application users. This completely destroys role isolation and violates the principle of least privilege.
2. **Catastrophic Referential Integrity Hazard:** `ON DELETE CASCADE` on `citizens(citizen_id)` in `business_permits` and `complaints`. In a municipal legal framework, deleting a citizen profile must NEVER automatically purge official issued business permits, tax liabilities, or criminal complaint records. Such actions must be restricted (`ON DELETE RESTRICT`) to preserve public records.
3. **Missing Constraints & Data Corruption Risks:** `fee_amount NUMERIC` lacks a `CHECK (fee_amount >= 0)` constraint, allowing negative financial figures; `contact_number` allows unformatted text strings; `permit_number` lacks uniqueness checks.

### 4. Technical Explanation
- In PostgreSQL, `GRANT ALL` on tables includes `DROP`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` rights. An operational account should only possess DML execution rights (`SELECT`, `INSERT`, `UPDATE`).
- Under Philippine municipal governance and standard accounting standards (LGU financial regulations), issued permits represent legal public instruments. Cascading deletes violate public record retention policies and destroy audit trails.
- Without database-level `CHECK` constraints, application bugs or bad ETL scripts can persist negative fees or arbitrary invalid statuses into the database.

### 5. Security and Performance Impact
- **Security:** Any compromised application connection could execute `TRUNCATE TABLE citizens;` or `DROP TABLE business_permits;`, causing catastrophic unrecoverable data loss.
- **Integrity:** Deleting an obsolete citizen record purges active business permits, producing phantom financial revenue records and untraceable municipal licenses.

### 6. Testing Procedure
1. Execute the raw AI script in a test schema.
2. Authenticate as `app_readwrite` and attempt to drop a table:
   ```sql
   SET ROLE app_readwrite;
   DROP TABLE business_permits;
   ```
   *Result with Raw AI Output:* Table was successfully dropped! (FAILED SECURITY CHECK).
3. Insert a business permit with negative fee:
   ```sql
   INSERT INTO business_permits (fee_amount) VALUES (-15000.00);
   ```
   *Result with Raw AI Output:* Negative fee accepted (FAILED INTEGRITY CHECK).
4. Delete a citizen with active permits:
   ```sql
   DELETE FROM citizens WHERE citizen_id = '...';
   ```
   *Result with Raw AI Output:* Active legal permits were silently deleted (FAILED REFERENTIAL CHECK).

### 7. Human-Verified Correction
The schema and roles were completely refactored in `sql/01_schema_rbac.sql`:
```sql
-- 1. Corrected Principle of Least Privilege
REVOKE ALL ON SCHEMA public FROM app_readwrite;
GRANT USAGE ON SCHEMA public TO app_readwrite;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO app_readwrite;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_readwrite;
-- Explicitly ensure DROP and TRUNCATE are revoked
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM app_readwrite;

-- 2. Enforced Legal Retention (ON DELETE RESTRICT)
ALTER TABLE business_permits
    DROP CONSTRAINT IF EXISTS business_permits_citizen_id_fkey,
    ADD CONSTRAINT business_permits_citizen_id_fkey
    FOREIGN KEY (citizen_id) REFERENCES citizens(citizen_id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

-- 3. Enforced Financial & Data Validation Constraints
ALTER TABLE business_permits
    ADD CONSTRAINT chk_permit_fee_positive CHECK (fee_amount >= 0),
    ADD CONSTRAINT chk_permit_number_format CHECK (permit_number ~* '^BP-[0-9]{4}-[0-9]{6}$'),
    ADD CONSTRAINT uq_permit_number UNIQUE (permit_number);

ALTER TABLE citizens
    ADD CONSTRAINT chk_citizen_contact CHECK (contact_number ~* '^(\+639|09)[0-9]{9}$'),
    ADD CONSTRAINT chk_citizen_email CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$');
```

### 8. Verification Evidence
- **RBAC Denial Assertion:** When `app_readwrite` attempts `DROP TABLE business_permits;`, PostgreSQL responds:
  `ERROR: 42501: must be owner of table business_permits`.
- **Constraint Rejection Assertion:** Inserting `fee_amount = -500.00` raises:
  `ERROR: 23514: new row for relation "business_permits" violates check constraint "chk_permit_fee_positive"`.
- **Referential Integrity Assertion:** Deleting a citizen with active permits raises:
  `ERROR: 23503: update or delete on table "citizens" violates foreign key constraint "business_permits_citizen_id_fkey" on table "business_permits"`.
- Verified and preserved in test execution logs.

---

## Defect 02 — Audit trail attributed every change to `dba_admin` (Triggers)

**Severity:** High. An audit log that cannot say *who* did something fails
its only job, while looking complete.

**What the AI-generated code did:** a single `SECURITY DEFINER` audit
function read `CURRENT_USER` to record the actor. Inside a
`SECURITY DEFINER` function, `CURRENT_USER` is always the function owner —
so every row was logged as `dba_admin`, no matter who actually ran the
statement.

**How it was caught:** live test on PostgreSQL 16.15 (2026-11-28). An
`app_readwrite` department INSERT was audited, but recorded as `dba_admin`.
A code read-through would not have caught this; only running it as a
different role did.

**Fix (v2):** split identity capture from the privileged write.
- `log_audit_change()` — `SECURITY INVOKER` trigger; captures identity in
  the caller's context: `login_user` (`session_user`, the authenticated
  login), `effective_role` (`current_user` at statement time), and the app
  claim from `sentinel.app_user`.
- `write_audit_row()` — `SECURITY DEFINER`, owned by `dba_admin`, performs
  the INSERT with three guards: refuses direct calls
  (`pg_trigger_depth() = 0`), rejects a claimed `session_user` that differs
  from the real session, and re-validates the app actor against active
  `staff` emails.
- New `identity_status` column (`NO_APP_ACTOR` / `VERIFIED` /
  `UNVERIFIED_ACTOR`) states how much each row's app attribution can be
  trusted.

**Verification:** v2 re-tested live, 14 checks. `app_readwrite` login is
recorded as `app_readwrite`; a spoofed unknown actor
(`mayor.fake@unisan.gov.ph`) is stored as NULL + `UNVERIFIED_ACTOR`;
direct calls to `write_audit_row()` are refused with 0 fake rows.

**Honest residual risk (stated, not hidden):** with one shared app login
(`app_readwrite`), the database cannot prove *which* app user a claim
belongs to — claiming a real staff email (`juan.officer@unisan.gov.ph`)
records VERIFIED, but the unspoofable `login_user = app_readwrite` sits on
the same row, so the mismatch is visible. `application_user` is evidence,
not proof. Real fix: per-user database logins or Supabase Auth JWTs.

**Lesson:** `SECURITY DEFINER` changes whose identity your code sees.
Any identity read inside it must be treated as the owner's, never the
caller's — capture identity before crossing that boundary.

---

## Defect 03 — National ID mask kept the last 4 *characters*, not digits (Compliance)

*First logged internally as proposed Defect 04; renumbered to 03 in this
merged log.*

**Severity:** Medium. The mask looked right in format but exposed the
wrong slice and broke the required `XXX-XX-1234` pattern.

**What the AI-generated code did:** `mask_national_id` took the last 4
characters of the stored value. For `1234-5678901-2` that produced
`XXX-XX-01-2`, because the trailing `-2` counted as characters.

**How it was caught:** live test of `04_views_masking.sql` on
PostgreSQL 16.15 (2026-11-28), 14 checks; the citizen view output did not
match the guide's format.

**Fix:** strip non-digits first, then take the last 4 digits:
`1234-5678901-2` → `XXX-XX-9012`. Re-verified after the fix; the leakage
check (no plain PhilSys ID, email, phone, street, full DOB, or exact
salary in view output) passed.

**Lesson:** formatted identifiers are not plain strings. Masking must
operate on the significant characters (digits), and the test data must
include the real punctuation — a test with an unformatted ID would have
passed the buggy version.

---

## Defect 04 — Masking views left raw PII readable by the app role (Compliance / RBAC)

*First logged internally as proposed Defect 05; renumbered to 04 in this
merged log.*

**Severity:** High as a design gap, even though no single line is "wrong":
the compliance layer could be bypassed entirely by the role it was meant
to constrain.

**What the AI-generated design did:** Phase 1 granted `app_readwrite`
SELECT on the base tables. The Phase 2 masking views were added on top,
but the base-table grant was never revisited — so `app_readwrite` could
still `SELECT` raw `citizens` and read unmasked PII directly.

**How it was caught:** live test, 2026-11-28. `audit_readonly` was
correctly denied base `citizens` SELECT, but `app_readwrite` SELECT on
raw `citizens` succeeded.

**Current state (documented, not papered over):** the views protect the
dashboard, reports, exports, and `audit_readonly`. They do not stop a
login with direct SQL access from reading raw PII. Real enforcement means
revoking base-table SELECT from `app_readwrite` and routing the app
through the views, which breaks the Phase 1 app's direct reads and needs
a separate write path — a follow-up decision, not a silent change.
Related honest limit: PII is hashed (SHA-256, with verify functions) and
masked in every reporting view, but not yet encrypted at rest;
`philsys_id` and `tin_number` are still stored in plain text by `01`.

**Lesson:** adding a safe path does not close the unsafe one. Every new
control has to be checked against the grants that already exist — the
question is not "is there a masked view?" but "is there any role that can
still read the raw table?"

---

## Performance and backup — measured 2026-12-09

- **Performance (Query Optimization):** measured live, not estimated.
  On PostgreSQL 16.2 (local sandbox, synthetic Section 0 seed: 100,000
  rows each in citizens, businesses, business_permits, complaints;
  `VACUUM ANALYZE` before measuring; median of 3 identical
  `EXPLAIN (ANALYZE, BUFFERS)` runs), Q1 permit compliance cost fell
  93.64% (5,352.58 → 340.40; 15.086 ms → 0.686 ms) and Q2 complaints
  queue cost fell 97.74% (6,048.13 → 136.61; 32.454 ms → 0.439 ms).
  Both exceed the guide's > 50% target. Honest limits: synthetic data,
  local sandbox — not Supabase production timings; index-only scans
  depend on a current visibility map. Full evidence:
  `docs/performance_report.md`. Defects 01–04 meet the "minimum 3"
  requirement on their own; this is recorded as a measured finding,
  not padded into a fifth defect.
- **Backup/restore:** the logical-dump Drill A path was run on
  2026-12-09 (local PostgreSQL 16.2): 88 MB custom-format dump in 37 s
  with SHA-256 checksum, restored into a fresh database in 81 s
  (under the 3:00 target), post-restore counts matching source
  (citizens / business_permits / complaints 100,000 each,
  `system_audit_logs` 200,001). RPO on this path is as of dump time;
  the PITR base-backup + WAL path is documented in
  `backups/restore_test.md` but was not exercised in that drill, and
  no PITR result is claimed.

---

## Defense script — minutes 5–8 (AI Audit overview)

1. **Defect 02 first (strongest):** "The AI's audit function logged every
   actor as `dba_admin` because `SECURITY DEFINER` masks `CURRENT_USER`.
   We caught it by running the test as `app_readwrite`, not by reading
   the code. The fix splits identity capture (`log_audit_change`,
   invoker) from the privileged write (`write_audit_row`, definer), and
   the trail now states its own trust level per row."
2. **Defect 04 second (design-level):** "Masked views existed, but the app
   role could still read the raw table. A safe path doesn't close the
   unsafe one — we documented the residual risk instead of hiding it
   behind a view."
3. **Defect 03 third (concrete):** "The ID mask took last 4 characters,
   not digits, so `1234-5678901-2` became `XXX-XX-01-2`. Formatted IDs
   need digit-aware masking, and test data with real punctuation."
4. **Close with the policy:** "Zero-Blind-Trust in practice: every AI
   output was run live as the role it constrained, with spoof and leakage
   tests, and the limits we couldn't close are written in the file."

If asked "is the PII encrypted?": hashed + masked, not encrypted at rest —
say it plainly, it is already in the audit.
