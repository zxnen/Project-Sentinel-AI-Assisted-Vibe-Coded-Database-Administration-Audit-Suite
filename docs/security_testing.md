# Project Sentinel: RBAC & Security Testing Methodology

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon  
**Domain:** Municipal Public Services System  

---

## 1. Security Architecture & Threat Model

Project Sentinel separates application roles from PostgreSQL login roles:

- Application roles: `system_developer`, `dba_admin`, `auditor`, `application_user`, `general_user`.
- PostgreSQL roles: `dba_admin`, `app_readwrite`, `audit_readonly`.

The backend authenticates the application user. Database connections use the least-privilege pool by default. Only the authenticated `dba_admin` application role is routed to raw base-table access. Other application roles use masked views for sensitive records.

The audit trigger function runs as its owner (`dba_admin`) so operational writes can be recorded without granting `app_readwrite` direct INSERT permission on `system_audit_logs`. It records `session_user` as the database login and reads the trusted backend's transaction-local `app.current_user` setting as the application identity.

---

## 2. Read-Only RBAC Verification

The dashboard RBAC verifier and `npm run test:rbac` inspect PostgreSQL privilege catalogs. They do not attempt INSERT, UPDATE, DELETE, DROP, TRUNCATE, or other destructive operations.

### Test Case 1: Raw PII vs. Masked Citizen View
- **Database role:** `app_readwrite`
- **Expected:** Raw `SELECT` on `public.citizens` is denied; `SELECT` on `public.v_citizens_masked` is allowed.
- **Catalog assertion:**
  ```sql
  SELECT
      has_table_privilege('app_readwrite', 'public.citizens', 'SELECT') AS raw_select,
      has_table_privilege('app_readwrite', 'public.v_citizens_masked', 'SELECT') AS masked_select;
  ```
- **Pass condition:** `raw_select = false` and `masked_select = true`.

### Test Case 2: Auditor Access Boundary
- **Database role:** `audit_readonly`
- **Expected:** The masked audit view is readable; the raw audit table, citizen table, and authentication records are not directly readable.
- **Catalog assertion:**
  ```sql
  SELECT
      has_table_privilege('audit_readonly', 'public.system_audit_logs', 'SELECT') AS raw_audit_select,
      has_table_privilege('audit_readonly', 'public.v_system_audit_logs_masked', 'SELECT') AS masked_audit_select,
      has_table_privilege('audit_readonly', 'public.app_users', 'SELECT') AS app_users_select;
  ```
- **Pass condition:** `raw_audit_select = false`, `masked_audit_select = true`, and `app_users_select = false`.

### Test Case 3: Application DML and Ownership Boundary
- **Database role:** `app_readwrite`
- **Expected:** INSERT and UPDATE are allowed on operational tables; DELETE and TRUNCATE are denied. The role cannot create objects in `public` or become a member of `dba_admin`.
- **Catalog assertion:**
  ```sql
  SELECT
      has_table_privilege('app_readwrite', 'public.citizens', 'INSERT') AS can_insert,
      has_table_privilege('app_readwrite', 'public.citizens', 'UPDATE') AS can_update,
      has_table_privilege('app_readwrite', 'public.citizens', 'DELETE') AS can_delete,
      has_table_privilege('app_readwrite', 'public.citizens', 'TRUNCATE') AS can_truncate,
      has_schema_privilege('app_readwrite', 'public', 'CREATE') AS can_create_schema_objects,
      pg_has_role('app_readwrite', 'dba_admin', 'MEMBER') AS is_dba_member;
  ```
- **Pass condition:** INSERT/UPDATE true; DELETE/TRUNCATE/schema CREATE/DBA membership false.

**PostgreSQL privilege clarification:** `DROP TABLE` and `ALTER TABLE` are controlled by object ownership and role membership, not by a table-level `GRANT` privilege. The verifier checks that operational tables are owned by `dba_admin` and that `app_readwrite` is not a member of that role. It does not execute a DROP or ALTER command.

### Test Case 4: DBA Raw Access
- **Database role:** `dba_admin`
- **Expected:** The DBA role retains raw SELECT access to the operational base tables.
- **Catalog assertion:**
  ```sql
  SELECT has_table_privilege('dba_admin', 'public.citizens', 'SELECT') AS can_read_raw_citizens;
  ```

---

## 3. Audit Trigger and Masking Verification

Run:

```bash
npm run test:audit-triggers
```

The test verifies:
1. One row-audit trigger is attached to each of the nine operational tables.
2. `app_readwrite` has masked-view access but no raw citizen SELECT.
3. `audit_readonly` has masked audit-view access but no raw audit-table or `app_users` SELECT.
4. INSERT, UPDATE, and DELETE trigger events include the expected old/new JSON values and application username.
5. Citizen PII is masked in `v_citizens_masked`.

The test runs its synthetic citizen INSERT/UPDATE/DELETE inside one transaction and rolls the transaction back. The synthetic row and corresponding audit rows are not committed.

---

## 4. Mutating Integration Test Safety

The authentication and audit API integration suites create, disable, or delete test accounts. They are disabled by default and require both:

```bash
RUN_MUTATING_INTEGRATION_TESTS=true
TEST_DATABASE_ISOLATED=true
```

Only set these flags when the API server and test connection are configured for a disposable test database. Test passwords must be supplied through private environment variables, never through `INITIAL_CREDENTIALS.txt` in a shared archive.


## 5. Masking Scope Limitation

The masking views are an access-control and presentation layer. Raw PII remains in the DBA-owned base tables so authorized DBA operations and existing data workflows can continue. This implementation does **not** provide column-level encryption or keyed application-layer hashing of PhilSys identifiers at rest. Any at-rest protection requires a separate design for key storage, rotation, recovery, uniqueness checks, ETL compatibility, and authorized decryption. Do not claim at-rest encryption until that work is implemented and verified.
