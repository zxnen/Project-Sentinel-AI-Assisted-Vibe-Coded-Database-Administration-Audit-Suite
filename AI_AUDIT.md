# Project Sentinel: AI Audit & Zero-Blind-Trust Defect Log (`AI_AUDIT.md`)

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon | **Project:** Project Sentinel - Web-Based DBA Administration and Audit Suite  
**Zero-Blind-Trust Policy:** All AI-generated database queries, schemas, permission grants, triggers, and backend code are strictly reviewed, tested in isolated environments, and corrected prior to production application.

---

## Audit Summary Tracker

| Defect # | Phase | Category | Description | Status | Verification |
| :---: | :---: | :--- | :--- | :---: | :--- |
| **01** | Phase 1 | **Security & Referential Integrity** | Overly permissive role privileges (`GRANT ALL`), catastrophic cascade delete on citizens/permits, and missing numeric constraints. | **RESOLVED** | Verified via `sql/01_schema_rbac.sql` & SQL test suite |
| **02** | Phase 2 | *Pending Phase 2* | *To be audited during Backup/Recovery/Triggers development* | PENDING | - |
| **03** | Phase 2 | *Pending Phase 2* | *To be audited during 100k Performance Query Optimization* | PENDING | - |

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
