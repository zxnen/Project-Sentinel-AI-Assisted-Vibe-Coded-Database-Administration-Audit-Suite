# Project Sentinel: AI Audit & Zero-Blind-Trust Defect Log (`AI_AUDIT.md`)

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon | **Project:** Project Sentinel - Web-Based DBA Administration and Audit Suite  
**Zero-Blind-Trust Policy:** All AI-generated database queries, schemas, permission grants, triggers, and backend code are strictly reviewed, tested in isolated environments, and corrected prior to production application.

---

## Audit Summary Tracker

| Defect # | Phase | Category | Description | Status | Verification |
| :---: | :---: | :--- | :--- | :---: | :--- |
| **01** | Phase 1 | **Security & Referential Integrity** | Overly broad table/schema grants, cascade-delete risk, and missing validation constraints in the reported initial output. | **CORRECTED IN SOURCE** | `sql/01_schema_rbac.sql`; live verification must use an isolated database |
| **02** | Phase 2 | **Audit Integrity** | Missing row-level audit triggers and audit writes made through a database role without source-defined INSERT permission. | **FIXED IN WORKING COPY** | `sql/03_triggers_audit.sql`, `server/src/auth.ts`, `server/src/index.ts`; integration test added |
| **03** | Phase 2 | **PII Confidentiality** | Data viewer returned raw rows; auditor role was granted access to authentication records containing password hashes and salts. | **MASKING FIXED; AT-REST PROTECTION PENDING** | `sql/04_views_masking.sql`, `sql/03_auth_rbac.sql`, `server/src/index.ts` |
| **04** | Phase 2 | **Verification Safety** | RBAC verifier attempted a real INSERT and DROP TABLE against the configured database. | **FIXED IN WORKING COPY** | `server/src/index.ts`, `tests/rbac_isolation.test.ts`; replaced with read-only catalog checks |

---

## AI Defect 01: Overly Permissive Role Privileges & Foreign Key Cascade Hazard

**Provenance note:** The prompt and raw-output excerpt below were already present in the supplied project file. The original AI conversation/export was not included, so the excerpt itself has not been independently authenticated.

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
1. **Overly Broad Table Privileges:** `GRANT ALL ON ALL TABLES ... TO app_readwrite;` grants every grantable table privilege, including `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER`. PostgreSQL does **not** grant `DROP TABLE` or `ALTER TABLE` through table-level `GRANT ALL`; those operations are controlled by object ownership and related ownership/membership rules. The original explanation overstated the effect, but the broad DML and TRUNCATE privileges are still inappropriate for a least-privilege application role.
2. **Catastrophic Referential Integrity Hazard:** `ON DELETE CASCADE` on `citizens(citizen_id)` in `business_permits` and `complaints`. In a municipal legal framework, deleting a citizen profile must NEVER automatically purge official issued business permits, tax liabilities, or criminal complaint records. Such actions must be restricted (`ON DELETE RESTRICT`) to preserve public records.
3. **Missing Constraints & Data Corruption Risks:** `fee_amount NUMERIC` lacks a `CHECK (fee_amount >= 0)` constraint, allowing negative financial figures; `contact_number` allows unformatted text strings; `permit_number` lacks uniqueness checks.

### 4. Technical Explanation
- In PostgreSQL, table-level `GRANT ALL` includes all grantable table privileges, such as `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER`. It does not grant `DROP` or `ALTER`; those are governed by ownership. Schema-level `CREATE` is a separate privilege.
- The corrected source grants `SELECT`, `INSERT`, and `UPDATE` only on the nine operational tables. The masking migration subsequently removes direct `SELECT` from sensitive base tables and grants access to masked views.
- Under Philippine municipal governance and standard accounting standards (LGU financial regulations), issued permits represent legal public instruments. Cascading deletes violate public record retention policies and destroy audit trails.
- Without database-level `CHECK` constraints, application bugs or bad ETL scripts can persist negative fees or arbitrary invalid statuses into the database.

### 5. Security and Performance Impact
- **Security:** Any compromised application connection granted `TRUNCATE` on the operational tables could execute `TRUNCATE TABLE citizens;` or `TRUNCATE TABLE business_permits;`. The schema-level `CREATE` grant would also let the role create and own new objects. Table-level `GRANT ALL` alone does not let it drop or alter existing tables owned by another role.
- **Integrity:** Deleting an obsolete citizen record purges active business permits, producing phantom financial revenue records and untraceable municipal licenses.

### 6. Testing Procedure

The following tests must be run only in a disposable database. The expected behavior is inferred from the reported raw SQL excerpt; the uploaded repository did not include execution logs proving these results.

1. Execute the raw AI script in an isolated test database.
2. Authenticate as `app_readwrite` and test the table-level `TRUNCATE` privilege:
   ```sql
   SET ROLE app_readwrite;
   TRUNCATE TABLE business_permits;
   ```
   *Expected from the reported grants:* `TRUNCATE` is permitted because table-level `GRANT ALL` includes the `TRUNCATE` privilege. This test must never be run against live data.
3. Insert a business permit with a negative fee:
   ```sql
   INSERT INTO business_permits (fee_amount) VALUES (-15000.00);
   ```
   *Expected from the reported table definition:* The row is not rejected by a non-negative fee CHECK constraint because the excerpt defines no such constraint. The actual INSERT also requires all other NOT NULL columns in a complete test fixture.
4. Delete a citizen with an active permit:
   ```sql
   DELETE FROM citizens WHERE citizen_id = '...';
   ```
   *Expected from the reported foreign key:* The referenced permit is eligible for cascading deletion because the excerpt specifies `ON DELETE CASCADE`. Use a complete fixture and verify the child-row count before and after.

### 7. Human-Verified Correction
The current source uses explicit table grants and restrictive foreign keys in `sql/01_schema_rbac.sql`. The relevant pattern is:
```sql
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public
FROM app_readwrite, audit_readonly;

REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public
FROM app_readwrite, audit_readonly;

GRANT USAGE ON SCHEMA public TO app_readwrite;

GRANT SELECT, INSERT, UPDATE ON
    public.departments,
    public.staff,
    public.citizens,
    public.businesses,
    public.business_permits,
    public.complaints,
    public.service_requests,
    public.facilities,
    public.assets
TO app_readwrite;

REVOKE CREATE ON SCHEMA public FROM app_readwrite, audit_readonly, PUBLIC;
```

The current table definitions also declare `ON DELETE RESTRICT` for citizen references, and include checks for non-negative permit fees, permit number format, uniqueness, and citizen contact/email formats. The later masking migration revokes direct `SELECT` on sensitive base tables and exposes approved masked views.

### 8. Verification Evidence

The following are the expected PostgreSQL outcomes when the corrected schema and grants are applied:

- **RBAC ownership assertion:** `app_readwrite` is not the owner of `business_permits` and is not a member of `dba_admin`, so it cannot drop or alter that table.
- **Constraint rejection:** inserting a negative permit fee should raise SQLSTATE `23514` for the non-negative fee CHECK constraint.
- **Referential integrity:** deleting a citizen referenced by a permit should raise SQLSTATE `23503` because the foreign key uses `ON DELETE RESTRICT`.

The uploaded repository did not include raw database execution logs for these assertions. Treat them as expected outcomes until they are rerun and captured in an isolated PostgreSQL test database.

---

## Additional Human-Verified Security Findings

The following findings were identified by reviewing the supplied repository. They are recorded as source-code audit findings, not as confirmed AI-generated defects. The original prompts and raw AI outputs for these findings were not included in the uploaded archive.

### Defect 02: Missing Row-Level Audit Triggers and Unreliable Audit Writes

**Evidence in the supplied source**
- `sql/01_schema_rbac.sql` created `system_audit_logs` and timestamp-update triggers, but no row-audit triggers for the nine operational tables.
- `server/src/auth.ts` originally inserted authentication events directly through `appPool`.
- The supplied grants did not grant `INSERT` on `system_audit_logs` to `app_readwrite`.
- The SQL Runner also attempted to insert its audit event through `appPool`, while the source grants did not authorize that insert.

**Risk**
Operational INSERT, UPDATE, and DELETE statements could occur without a database-level row audit. Authentication and SQL Runner audit writes could fail under the permissions defined by the source scripts.

**Correction in the working copy**
- `sql/03_triggers_audit.sql` adds an AFTER INSERT/UPDATE/DELETE trigger to all nine operational tables.
- The trigger function is `SECURITY DEFINER`, owned by `dba_admin`, uses a fixed `search_path`, and records `session_user` separately from the transaction-local `app.current_user`.
- Authentication and SQL Runner audit events are written through the backend's privileged `adminPool`; `app_readwrite` is not granted direct INSERT access to the raw audit table.
- `server/src/db.ts` attaches the authenticated username transaction-locally for SQL Runner execution.

**Verification**
`tests/audit_triggers_masking.test.ts` checks trigger installation and INSERT/UPDATE/DELETE records. Its DML and generated audit rows are rolled back in one transaction. The test has been added but has not been run against a PostgreSQL instance in this review.

**AI provenance required for coursework:** Add the original prompt and raw AI output only if they exist. Do not label this finding AI-generated without that evidence.

### Defect 03: PII Exposure Through the Data Viewer and Auditor Grants

**Evidence in the supplied source**
- `server/src/index.ts` originally used `SELECT * FROM public.${table}` for every allowed table.
- `sql/01_schema_rbac.sql` granted `SELECT` on the raw operational tables to `app_readwrite`.
- `sql/03_auth_rbac.sql` granted `SELECT` on `app_users` to `audit_readonly`, exposing authentication columns such as `password_hash` and `salt`.

**Risk**
Application roles could receive raw citizen, staff, and business information through the data viewer. The auditor database role could read password hashes and salts even though it only needs audit/reporting access.

**Correction in the working copy**
- `sql/04_views_masking.sql` creates security-barrier views for departments, staff, citizens, businesses, permits, complaints, service requests, and audit logs.
- It revokes direct `SELECT` on sensitive base tables from `app_readwrite`, and grants access to the corresponding masked views.
- It removes raw audit-table access from `audit_readonly`, grants that role only the masked audit view, and masks sensitive JSON keys and query text.
- `sql/03_auth_rbac.sql` removes the auditor grant on `app_users`.
- `server/src/index.ts` routes non-DBA users to masked views and reserves raw base-table access for the `dba_admin` application role.

**Scope limitation:** These views mask values returned to non-DBA roles; they do not encrypt the underlying PII at rest. Column-level encryption or keyed application-layer hashing for national identifiers is not implemented in this patch. Do not describe the database as having at-rest PII encryption until a separate key-management and migration design is approved and tested.

**Verification**
`tests/audit_triggers_masking.test.ts` checks selected masked values and the relevant role grants. The test has been added but has not been run against PostgreSQL in this review.

**AI provenance required for coursework:** Add the original prompt and raw AI output only if they exist. Do not label this finding AI-generated without that evidence.

### Defect 04: Destructive RBAC Verification Endpoint

**Evidence in the supplied source**
- The original `/api/rbac/verify` route attempted an INSERT into `public.citizens` using `audit_readonly`.
- It also attempted `DROP TABLE public.complaints` using `app_readwrite`.
- `tests/rbac_isolation.test.ts` contained the same live INSERT and DROP approach.

**Risk**
If permissions were misconfigured, the verification endpoint could write test data or drop an operational table. A security test should not perform destructive actions against whichever database happens to be configured.

**Correction in the working copy**
- `/api/rbac/verify` now uses read-only PostgreSQL privilege-catalog functions.
- `tests/rbac_isolation.test.ts` now inspects grants and ownership metadata without attempting DML or DDL.
- The UI explains that the verification is read-only and does not claim to demonstrate an actual `42501` error by executing a destructive command.

**Verification**
Static source inspection confirms that the revised verifier contains only a `SELECT` against privilege/catalog functions. The TypeScript build and database-backed checks remain to be run.

**AI provenance required for coursework:** Add the original prompt and raw AI output only if they exist. Do not label this finding AI-generated without that evidence.

---

## Submission Evidence Still Required

The COMP 018 activity requires original prompts and raw AI-generated output for the required AI defects. The uploaded repository contained one reported prompt/output excerpt in Defect 01, but no original generation transcript and no raw AI outputs for Defects 02–04. Obtain and attach the actual source material before claiming that all required AI-generated defects have been documented.

No database migration or live-database verification was executed as part of this source review.
