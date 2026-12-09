-- =============================================================================
-- PROJECT SENTINEL: 04_views_masking.sql
-- Purpose: Mask sensitive fields for every non-DBA application role.
-- Prerequisite: sql/01_schema_rbac.sql, sql/03_auth_rbac.sql,
--               and sql/03_triggers_audit.sql
-- Run as postgres or a role authorized to transfer ownership to dba_admin.
-- =============================================================================

BEGIN;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO dba_admin;
GRANT USAGE ON SCHEMA public TO app_readwrite, audit_readonly;

-- Department contact details are masked for non-DBA users.
CREATE OR REPLACE VIEW public.v_departments_masked
WITH (security_barrier = true) AS
SELECT
    department_id,
    department_code,
    department_name,
    location,
    budget,
    CASE
        WHEN contact_email IS NULL THEN NULL
        WHEN position('@' IN contact_email) > 1
            THEN left(contact_email, 1) || '***@' || split_part(contact_email, '@', 2)
        ELSE '***'
    END AS contact_email,
    CASE
        WHEN contact_phone IS NULL THEN NULL
        ELSE '***-***-' || right(regexp_replace(contact_phone, '[^0-9]', '', 'g'), 4)
    END AS contact_phone,
    created_at,
    updated_at
FROM public.departments;

-- Staff names, employee numbers, contact details, and salary are masked.
CREATE OR REPLACE VIEW public.v_staff_masked
WITH (security_barrier = true) AS
SELECT
    staff_id,
    department_id,
    CASE
        WHEN employee_number IS NULL THEN NULL
        ELSE '***' || right(employee_number, 4)
    END AS employee_number,
    CASE WHEN first_name IS NULL THEN NULL ELSE left(first_name, 1) || '***' END AS first_name,
    CASE WHEN last_name IS NULL THEN NULL ELSE left(last_name, 1) || '***' END AS last_name,
    CASE
        WHEN email IS NULL THEN NULL
        WHEN position('@' IN email) > 1
            THEN left(email, 1) || '***@' || split_part(email, '@', 2)
        ELSE '***'
    END AS email,
    CASE
        WHEN phone IS NULL THEN NULL
        ELSE '***-***-' || right(regexp_replace(phone, '[^0-9]', '', 'g'), 4)
    END AS phone,
    job_title,
    role_level,
    NULL::NUMERIC(10,2) AS salary,
    is_active,
    created_at,
    updated_at
FROM public.staff;

-- Citizen identity and sensitive personal information are masked or withheld.
CREATE OR REPLACE VIEW public.v_citizens_masked
WITH (security_barrier = true) AS
SELECT
    citizen_id,
    CASE
        WHEN philsys_id IS NULL THEN NULL
        ELSE 'XXX-XX-' || right(philsys_id, 4)
    END AS philsys_id,
    CASE WHEN first_name IS NULL THEN NULL ELSE left(first_name, 1) || '***' END AS first_name,
    NULL::VARCHAR(50) AS middle_name,
    CASE WHEN last_name IS NULL THEN NULL ELSE left(last_name, 1) || '***' END AS last_name,
    NULL::DATE AS date_of_birth,
    NULL::VARCHAR(10) AS gender,
    NULL::VARCHAR(20) AS civil_status,
    NULL::VARCHAR(150) AS address_street,
    barangay,
    city_municipality,
    province,
    CASE
        WHEN contact_number IS NULL THEN NULL
        ELSE '***-***-' || right(regexp_replace(contact_number, '[^0-9]', '', 'g'), 4)
    END AS contact_number,
    CASE
        WHEN email IS NULL THEN NULL
        WHEN position('@' IN email) > 1
            THEN left(email, 1) || '***@' || split_part(email, '@', 2)
        ELSE '***'
    END AS email,
    NULL::BOOLEAN AS is_registered_voter,
    created_at,
    updated_at
FROM public.citizens;

-- Business owner references, tax/registration identifiers, street address,
-- and capital investment are withheld from non-DBA users.
CREATE OR REPLACE VIEW public.v_businesses_masked
WITH (security_barrier = true) AS
SELECT
    business_id,
    NULL::UUID AS citizen_id,
    business_name,
    trade_name,
    CASE WHEN registration_number IS NULL THEN NULL ELSE '***' || right(registration_number, 4) END AS registration_number,
    CASE WHEN tin_number IS NULL THEN NULL ELSE '***' || right(tin_number, 4) END AS tin_number,
    business_type,
    NULL::VARCHAR(150) AS address_street,
    barangay,
    NULL::NUMERIC(14,2) AS capital_investment,
    created_at,
    updated_at
FROM public.businesses;

-- Permit records remain visible, but personal references and full permit
-- identifiers are masked.
CREATE OR REPLACE VIEW public.v_business_permits_masked
WITH (security_barrier = true) AS
SELECT
    permit_id,
    business_id,
    NULL::UUID AS citizen_id,
    CASE WHEN permit_number IS NULL THEN NULL ELSE '***' || right(permit_number, 4) END AS permit_number,
    permit_type,
    fee_amount,
    penalty_amount,
    payment_status,
    permit_status,
    issued_date,
    expiry_date,
    NULL::UUID AS approved_by_staff_id,
    created_at,
    updated_at
FROM public.business_permits;

-- Free-text complaint content and exact incident locations may contain
-- personal information, so they are redacted for non-DBA users.
CREATE OR REPLACE VIEW public.v_complaints_masked
WITH (security_barrier = true) AS
SELECT
    complaint_id,
    complaint_ticket,
    NULL::UUID AS citizen_id,
    department_id,
    NULL::UUID AS assigned_staff_id,
    incident_date,
    NULL::VARCHAR(150) AS incident_location,
    category,
    '[REDACTED]'::TEXT AS description,
    priority,
    status,
    CASE WHEN resolution_notes IS NULL THEN NULL ELSE '[REDACTED]' END AS resolution_notes,
    resolved_at,
    created_at,
    updated_at
FROM public.complaints;

-- Service request descriptions can contain personal or sensitive details.
CREATE OR REPLACE VIEW public.v_service_requests_masked
WITH (security_barrier = true) AS
SELECT
    request_id,
    request_ticket,
    NULL::UUID AS citizen_id,
    department_id,
    NULL::UUID AS assigned_staff_id,
    service_type,
    '[REDACTED]'::TEXT AS description,
    urgency,
    status,
    scheduled_date,
    completed_at,
    created_at,
    updated_at
FROM public.service_requests;

-- Auditors can inspect event metadata, but not raw query text or sensitive
-- before/after JSON fields. dba_admin retains raw access to the base table.
CREATE OR REPLACE VIEW public.v_system_audit_logs_masked
WITH (security_barrier = true) AS
SELECT
    audit_id,
    table_name,
    record_id,
    action_type,
    CASE
        WHEN old_values IS NULL THEN NULL
        ELSE old_values - ARRAY[
            'philsys_id', 'first_name', 'middle_name', 'last_name',
            'date_of_birth', 'gender', 'civil_status', 'address_street',
            'contact_number', 'contact_email', 'contact_phone', 'email',
            'is_registered_voter',
            'employee_number', 'phone', 'salary', 'tin_number',
            'registration_number', 'capital_investment', 'citizen_id',
            'staff_id', 'assigned_staff_id', 'approved_by_staff_id',
            'description', 'resolution_notes', 'incident_location',
            'password_hash', 'salt', 'password', 'new_password', 'token',
            'session_id', 'user_agent', 'permit_number', 'complaint_ticket',
            'request_ticket'
        ]::TEXT[]
    END AS old_values,
    CASE
        WHEN new_values IS NULL THEN NULL
        ELSE new_values - ARRAY[
            'philsys_id', 'first_name', 'middle_name', 'last_name',
            'date_of_birth', 'gender', 'civil_status', 'address_street',
            'contact_number', 'contact_email', 'contact_phone', 'email',
            'is_registered_voter',
            'employee_number', 'phone', 'salary', 'tin_number',
            'registration_number', 'capital_investment', 'citizen_id',
            'staff_id', 'assigned_staff_id', 'approved_by_staff_id',
            'description', 'resolution_notes', 'incident_location',
            'password_hash', 'salt', 'password', 'new_password', 'token',
            'session_id', 'user_agent', 'permit_number', 'complaint_ticket',
            'request_ticket'
        ]::TEXT[]
    END AS new_values,
    database_user,
    application_user,
    client_ip,
    NULL::TEXT AS query_text,
    timestamp,
    status
FROM public.system_audit_logs;

-- Views are owned by dba_admin, which owns the underlying base tables.
ALTER VIEW public.v_departments_masked OWNER TO dba_admin;
ALTER VIEW public.v_staff_masked OWNER TO dba_admin;
ALTER VIEW public.v_citizens_masked OWNER TO dba_admin;
ALTER VIEW public.v_businesses_masked OWNER TO dba_admin;
ALTER VIEW public.v_business_permits_masked OWNER TO dba_admin;
ALTER VIEW public.v_complaints_masked OWNER TO dba_admin;
ALTER VIEW public.v_service_requests_masked OWNER TO dba_admin;
ALTER VIEW public.v_system_audit_logs_masked OWNER TO dba_admin;

-- Remove direct access to sensitive base-table rows while preserving the
-- application's existing INSERT/UPDATE rights.
REVOKE SELECT ON TABLE
    public.departments,
    public.staff,
    public.citizens,
    public.businesses,
    public.business_permits,
    public.complaints,
    public.service_requests
FROM PUBLIC, app_readwrite;

-- Preserve the intended application write surface even if this migration is
-- applied to a database with stale broad table grants.
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE
    public.departments,
    public.staff,
    public.citizens,
    public.businesses,
    public.business_permits,
    public.complaints,
    public.service_requests
FROM PUBLIC, app_readwrite;

-- The raw audit table is DBA-only. Auditors use the masked view.
REVOKE ALL PRIVILEGES ON TABLE public.system_audit_logs
FROM PUBLIC, app_readwrite, audit_readonly;

REVOKE ALL PRIVILEGES ON TABLE
    public.v_departments_masked,
    public.v_staff_masked,
    public.v_citizens_masked,
    public.v_businesses_masked,
    public.v_business_permits_masked,
    public.v_complaints_masked,
    public.v_service_requests_masked,
    public.v_system_audit_logs_masked
FROM PUBLIC, app_readwrite, audit_readonly;

GRANT SELECT ON TABLE
    public.v_departments_masked,
    public.v_staff_masked,
    public.v_citizens_masked,
    public.v_businesses_masked,
    public.v_business_permits_masked,
    public.v_complaints_masked,
    public.v_service_requests_masked
TO app_readwrite;

GRANT SELECT ON TABLE public.v_system_audit_logs_masked TO audit_readonly;

COMMIT;
