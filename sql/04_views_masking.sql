-- ==============================================================================
-- PROJECT SENTINEL: 04_views_masking.sql
-- Course: COMP 018 - Database Administration | PUP Unisan Campus
-- Instructor: Ryan P. Villalon
-- Domain: Municipal Public Services System (10 tables, 3NF)
-- Phase: 2, Session 3 — Compliance & Data Hardening (GDPR / Data Privacy Act)
-- Depends on: sql/01_schema_rbac.sql (creates the 10 tables, the 3 roles,
--   and enables pgcrypto). Run 01 first, then this file.
--   psql "$DATABASE_URL" -f sql/01_schema_rbac.sql
--   psql "$DATABASE_URL" -f sql/04_views_masking.sql
--
-- What the official guide requires (FOR_DISTRIBUTION_-_COMP_018 guide):
--   * Data Masking Views for non-administrative roles, obscuring PII
--     (e.g. masking National IDs as XXX-XX-1234 and emails as
--     j***@domain.com).
--   * Apply column-level encryption or application-layer hashing for
--     sensitive fields (e.g. passwords, SSNs, financial records).
--
-- What this file does, mapped to the guide:
--   * Section 1 — masking functions: mask_email, mask_phone,
--     mask_national_id, mask_tin, mask_employee_number. One function
--     per rule, so the rule is defined once and every view uses it.
--   * Section 2 — 6 compliance views (vw_citizen_compliance,
--     vw_staff_compliance, vw_department_compliance,
--     vw_business_compliance, vw_permit_compliance,
--     vw_audit_log_compliance). No view uses SELECT *; every column
--     is listed, so a new PII column added to a base table can never
--     leak through a view by accident.
--   * Section 3 — hashing: SHA-256 hashes of philsys_id and
--     tin_number, kept in sync by trigger, plus verify functions
--     that answer "does this plain value match?" without ever
--     returning the stored value. pgcrypto was already enabled in 01.
--   * Section 4 — grants: views are readable by app_readwrite and
--     audit_readonly. The verify functions are executable by both.
--   * Section 5 — verification queries. Run them after this file.
--
-- Design decisions worth defending on Dec 9:
--   1. Masking is deterministic and format-preserving where it
--      matters: an email keeps its first letter and its domain
--      (j***@domain.com), a phone keeps only its last 4 digits,
--      a national ID keeps only its last 4 (XXX-XX-1234, exactly
--      the guide's example). A masked value is still recognisable
--      enough to match a record, and useless enough to steal.
--   2. Minimisation, not just masking: date_of_birth becomes a
--      birth year, street address becomes barangay + city only,
--      exact salary becomes a salary band, query_text is dropped
--      from the audit view entirely (it can contain PII literals).
--   3. The audit view scrubs PII inside old_values / new_values
--      JSONB, because the 03 audit triggers store whole rows.
--      Masking the citizen table but leaving the audit log full
--      of plain emails and PhilSys IDs would defeat the point.
--   4. Hashing is NOT a replacement for the plain columns, and
--      this file does not pretend it is. citizens.philsys_id and
--      businesses.tin_number are still stored in plain text by
--      01, because the app needs them. The hash columns exist so
--      lookups and verification can happen without handling the
--      plain value, and so a future migration to pgcrypto
--      encryption (pgp_sym_encrypt) has a verified pattern to
--      follow. If the instructor asks "is the PII encrypted?",
--      the honest answer is: hashed for verification, masked in
--      every reporting view, not yet encrypted at rest.
--   5. Honest residual risk — the views do NOT revoke the base
--      tables. Phase 1 granted app_readwrite SELECT on all 9
--      operational tables, so anyone with that login and direct
--      SQL access can still SELECT the raw citizens table. These
--      views protect every downstream consumer that uses them —
--      the dashboard, reports, exports, audit_readonly — but
--      they are not access control on their own. Real enforcement
--      would mean revoking base-table SELECT from app_readwrite
--      and routing the app through the views, which breaks the
--      Phase 1 app's direct reads and needs a separate write
--      path. That is a Phase 2 follow-up decision, not something
--      to hide behind a view.
--   6. Re-runnable: CREATE OR REPLACE for functions and views,
--      ADD COLUMN IF NOT EXISTS, DROP TRIGGER IF EXISTS before
--      CREATE TRIGGER. Re-running this file never drops data.
--
-- Version: v1, 2026-11-28 — Function 1 of Phase 2, built from the
--   real 01 schema (citizens.philsys_id, citizens.email,
--   citizens.contact_number, citizens.date_of_birth,
--   citizens.address_street, staff.email/phone/salary/
--   employee_number, departments.contact_email/phone,
--   businesses.tin_number/registration_number).
-- ==============================================================================

-- Supabase installs pgcrypto in the `extensions` schema; local PostgreSQL
-- usually puts it in `public`. Including both keeps digest() resolvable
-- in either environment (nonexistent schemas in search_path are ignored).
SET search_path = public, extensions, pg_temp;

-- ------------------------------------------------------------------------------
-- Section 1: Masking functions
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mask_email(p_email TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_email IS NULL THEN NULL
        WHEN p_email NOT LIKE '%@%' THEN '***'
        ELSE left(p_email, 1) || '***@' || split_part(p_email, '@', 2)
    END;
$$;

CREATE OR REPLACE FUNCTION public.mask_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_phone IS NULL THEN NULL
        WHEN length(regexp_replace(p_phone, '\D', '', 'g')) < 4 THEN '***-***-****'
        ELSE '***-***-' || right(regexp_replace(p_phone, '\D', '', 'g'), 4)
    END;
$$;

CREATE OR REPLACE FUNCTION public.mask_national_id(p_id TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    -- Last 4 *digits*, not last 4 characters: '1234-5678901-2'
    -- must become XXX-XX-9012, not XXX-XX-01-2 (the dash is not
    -- a digit). Caught by the live test on 2026-11-28.
    SELECT CASE
        WHEN p_id IS NULL THEN NULL
        WHEN length(regexp_replace(p_id, '\D', '', 'g')) < 4 THEN 'XXX-XX-****'
        ELSE 'XXX-XX-' || right(regexp_replace(p_id, '\D', '', 'g'), 4)
    END;
$$;

CREATE OR REPLACE FUNCTION public.mask_tin(p_tin TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_tin IS NULL THEN NULL
        WHEN length(regexp_replace(p_tin, '\D', '', 'g')) < 4 THEN '***-***-****'
        ELSE '***-***-' || right(regexp_replace(p_tin, '\D', '', 'g'), 4)
    END;
$$;

CREATE OR REPLACE FUNCTION public.mask_employee_number(p_emp_no TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_emp_no IS NULL THEN NULL
        WHEN length(p_emp_no) < 4 THEN 'EMP-****'
        ELSE 'EMP-****-' || right(p_emp_no, 4)
    END;
$$;

-- Scrub PII keys inside a flat JSONB row (audit old/new values).
-- Known PII keys are masked; every other key is passed through
-- unchanged, with its original JSON type preserved.
CREATE OR REPLACE FUNCTION public.scrub_pii_jsonb(p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_pair RECORD;
    v_out JSONB := '{}'::JSONB;
BEGIN
    IF p_data IS NULL THEN
        RETURN NULL;
    END IF;
    FOR v_pair IN SELECT key, value FROM jsonb_each(p_data)
    LOOP
        v_out := v_out || jsonb_build_object(
            v_pair.key,
            CASE
                WHEN v_pair.key IN ('email', 'contact_email')
                    THEN to_jsonb(public.mask_email(v_pair.value #>> '{}'))
                WHEN v_pair.key IN ('contact_number', 'phone')
                    THEN to_jsonb(public.mask_phone(v_pair.value #>> '{}'))
                WHEN v_pair.key = 'philsys_id'
                    THEN to_jsonb(public.mask_national_id(v_pair.value #>> '{}'))
                WHEN v_pair.key = 'tin_number'
                    THEN to_jsonb(public.mask_tin(v_pair.value #>> '{}'))
                WHEN v_pair.key = 'employee_number'
                    THEN to_jsonb(public.mask_employee_number(v_pair.value #>> '{}'))
                WHEN v_pair.key = 'address_street'
                    THEN to_jsonb('[REDACTED]'::TEXT)
                WHEN v_pair.key = 'date_of_birth'
                    THEN to_jsonb(left(v_pair.value #>> '{}', 4))
                ELSE v_pair.value
            END
        );
    END LOOP;
    RETURN v_out;
END;
$$;

-- ------------------------------------------------------------------------------
-- Section 2: Compliance views
-- ------------------------------------------------------------------------------

-- Citizens: name and barangay kept (staff need to identify the person
-- they are serving); PhilSys ID, email, phone, street address and
-- full date of birth are masked or minimised.
CREATE OR REPLACE VIEW public.vw_citizen_compliance AS
SELECT
    citizen_id,
    public.mask_national_id(philsys_id) AS philsys_id,
    first_name,
    middle_name,
    last_name,
    EXTRACT(YEAR FROM date_of_birth)::INT AS birth_year,
    gender,
    civil_status,
    barangay,
    city_municipality,
    province,
    public.mask_phone(contact_number) AS contact_number,
    public.mask_email(email) AS email,
    is_registered_voter,
    created_at,
    updated_at
FROM public.citizens;

-- Staff: exact salary hidden behind a band; email, phone and
-- employee number masked.
CREATE OR REPLACE VIEW public.vw_staff_compliance AS
SELECT
    staff_id,
    department_id,
    public.mask_employee_number(employee_number) AS employee_number,
    first_name,
    last_name,
    public.mask_email(email) AS email,
    public.mask_phone(phone) AS phone,
    job_title,
    role_level,
    CASE
        WHEN salary < 25000 THEN 'UNDER 25K'
        WHEN salary < 50000 THEN '25K - 49K'
        ELSE '50K AND ABOVE'
    END AS salary_band,
    is_active,
    created_at,
    updated_at
FROM public.staff;

-- Departments: contact email and phone masked; budget kept, it is
-- a public municipal figure, not personal data.
CREATE OR REPLACE VIEW public.vw_department_compliance AS
SELECT
    department_id,
    department_code,
    department_name,
    location,
    budget,
    public.mask_email(contact_email) AS contact_email,
    public.mask_phone(contact_phone) AS contact_phone,
    created_at,
    updated_at
FROM public.departments;

-- Businesses: TIN and registration number masked to last 4;
-- capital shown as a band, not an exact figure.
CREATE OR REPLACE VIEW public.vw_business_compliance AS
SELECT
    business_id,
    citizen_id,
    business_name,
    trade_name,
    public.mask_tin(registration_number) AS registration_number,
    public.mask_tin(tin_number) AS tin_number,
    business_type,
    barangay,
    CASE
        WHEN capital_investment < 100000 THEN 'UNDER 100K'
        WHEN capital_investment < 1000000 THEN '100K - 999K'
        ELSE '1M AND ABOVE'
    END AS capital_band,
    created_at,
    updated_at
FROM public.businesses;

-- Permits, joined to the masked citizen and business views so no
-- plain PII enters through the join. Permit number, fees and
-- statuses are public regulatory records and are kept in full.
CREATE OR REPLACE VIEW public.vw_permit_compliance AS
SELECT
    p.permit_id,
    p.business_id,
    p.citizen_id,
    p.permit_number,
    p.permit_type,
    p.fee_amount,
    p.penalty_amount,
    p.payment_status,
    p.permit_status,
    p.issued_date,
    p.expiry_date,
    b.business_name,
    b.trade_name,
    c.first_name AS citizen_first_name,
    c.last_name AS citizen_last_name,
    c.philsys_id AS citizen_philsys_id,
    c.email AS citizen_email,
    c.contact_number AS citizen_contact_number,
    p.created_at,
    p.updated_at
FROM public.business_permits p
JOIN public.vw_business_compliance b ON b.business_id = p.business_id
JOIN public.vw_citizen_compliance c ON c.citizen_id = p.citizen_id;

-- Audit log: old/new values scrubbed, query_text dropped (it can
-- contain PII literals), client IP reduced to its network, and any
-- email-shaped actor masked. The audit trail itself stays intact:
-- table, action, actor role and timestamp are all kept.
CREATE OR REPLACE VIEW public.vw_audit_log_compliance AS
SELECT
    audit_id,
    table_name,
    record_id,
    action_type,
    public.scrub_pii_jsonb(old_values) AS old_values,
    public.scrub_pii_jsonb(new_values) AS new_values,
    database_user,
    public.mask_email(application_user) AS application_user,
    CASE
        WHEN client_ip IS NULL THEN NULL
        ELSE regexp_replace(host(client_ip), '\.\d+$', '.0')::INET
    END AS client_ip_network,
    timestamp,
    status
FROM public.system_audit_logs;

-- ------------------------------------------------------------------------------
-- Section 3: Hashing for sensitive identifiers
-- ------------------------------------------------------------------------------

ALTER TABLE public.citizens
    ADD COLUMN IF NOT EXISTS philsys_id_hash TEXT;

ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS tin_number_hash TEXT;

-- Backfill hashes for rows that already exist.
UPDATE public.citizens
SET philsys_id_hash = encode(digest(philsys_id, 'sha256'), 'hex')
WHERE philsys_id_hash IS NULL;

UPDATE public.businesses
SET tin_number_hash = encode(digest(tin_number, 'sha256'), 'hex')
WHERE tin_number_hash IS NULL;

CREATE OR REPLACE FUNCTION public.sync_pii_hash()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    IF TG_TABLE_NAME = 'citizens' THEN
        NEW.philsys_id_hash := encode(digest(NEW.philsys_id, 'sha256'), 'hex');
    ELSIF TG_TABLE_NAME = 'businesses' THEN
        NEW.tin_number_hash := encode(digest(NEW.tin_number, 'sha256'), 'hex');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_philsys_hash ON public.citizens;
CREATE TRIGGER trg_sync_philsys_hash
BEFORE INSERT OR UPDATE OF philsys_id ON public.citizens
FOR EACH ROW EXECUTE FUNCTION public.sync_pii_hash();

DROP TRIGGER IF EXISTS trg_sync_tin_hash ON public.businesses;
CREATE TRIGGER trg_sync_tin_hash
BEFORE INSERT OR UPDATE OF tin_number ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.sync_pii_hash();

-- Verify a plain value against the stored hash without returning
-- the stored value. Returns true/false only.
CREATE OR REPLACE FUNCTION public.verify_citizen_philsys(
    p_citizen_id UUID, p_plain TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.citizens
        WHERE citizen_id = p_citizen_id
          AND philsys_id_hash = encode(digest(p_plain, 'sha256'), 'hex')
    );
$$;

CREATE OR REPLACE FUNCTION public.verify_business_tin(
    p_business_id UUID, p_plain TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.businesses
        WHERE business_id = p_business_id
          AND tin_number_hash = encode(digest(p_plain, 'sha256'), 'hex')
    );
$$;

ALTER FUNCTION public.mask_email(TEXT) OWNER TO dba_admin;
ALTER FUNCTION public.mask_phone(TEXT) OWNER TO dba_admin;
ALTER FUNCTION public.mask_national_id(TEXT) OWNER TO dba_admin;
ALTER FUNCTION public.mask_tin(TEXT) OWNER TO dba_admin;
ALTER FUNCTION public.mask_employee_number(TEXT) OWNER TO dba_admin;
ALTER FUNCTION public.scrub_pii_jsonb(JSONB) OWNER TO dba_admin;
ALTER FUNCTION public.sync_pii_hash() OWNER TO dba_admin;
ALTER FUNCTION public.verify_citizen_philsys(UUID, TEXT) OWNER TO dba_admin;
ALTER FUNCTION public.verify_business_tin(UUID, TEXT) OWNER TO dba_admin;

ALTER VIEW public.vw_citizen_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_staff_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_department_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_business_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_permit_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_audit_log_compliance OWNER TO dba_admin;

-- ------------------------------------------------------------------------------
-- Section 4: Grants — views readable by app and auditor roles
-- ------------------------------------------------------------------------------

GRANT SELECT ON
    public.vw_citizen_compliance,
    public.vw_staff_compliance,
    public.vw_department_compliance,
    public.vw_business_compliance,
    public.vw_permit_compliance,
    public.vw_audit_log_compliance
TO app_readwrite, audit_readonly;

GRANT EXECUTE ON FUNCTION
    public.verify_citizen_philsys(UUID, TEXT),
    public.verify_business_tin(UUID, TEXT)
TO app_readwrite, audit_readonly;

-- NOTE (see design decision 5): base-table SELECT grants from 01
-- are intentionally NOT revoked here. These views protect
-- downstream consumers; they do not, on their own, stop a login
-- with direct SQL access from reading the raw tables.

-- ------------------------------------------------------------------------------
-- Section 5: Verification queries (run after loading this file)
-- ------------------------------------------------------------------------------
-- SELECT public.mask_email('juan.dela.cruz@gmail.com');
--   -- j***@gmail.com
-- SELECT public.mask_phone('+639171234567');
--   -- ***-***-4567
-- SELECT public.mask_national_id('1234-5678901-2');
--   -- XXX-XX-9012  (last 4 digits of the value supplied)
-- SELECT philsys_id, email, contact_number, birth_year
--   FROM public.vw_citizen_compliance LIMIT 5;
-- SELECT email, phone, salary_band FROM public.vw_staff_compliance LIMIT 5;
-- SELECT tin_number, registration_number, capital_band
--   FROM public.vw_business_compliance LIMIT 5;
-- SELECT public.verify_citizen_philsys('<citizen_id>', '<plain philsys id>');
--   -- true for the correct value, false for a wrong one
-- -- As audit_readonly: SELECT * FROM public.vw_citizen_compliance LIMIT 5;
-- --   must succeed. SELECT * FROM public.citizens; must FAIL
-- --   (audit_readonly has no grant on the base table in 01).
