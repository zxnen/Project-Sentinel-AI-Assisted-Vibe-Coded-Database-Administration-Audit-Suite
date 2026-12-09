-- =============================================================================
-- PROJECT SENTINEL: 03_triggers_audit.sql
-- Purpose: Database-level row auditing for all operational tables.
-- Prerequisite: sql/01_schema_rbac.sql and sql/03_auth_rbac.sql
-- Run as postgres or a role authorized to transfer ownership to dba_admin.
-- =============================================================================

BEGIN;

-- Keep object creation restricted to the project administrator.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO dba_admin;

ALTER TABLE public.system_audit_logs OWNER TO dba_admin;
ALTER TABLE public.system_audit_logs
    ALTER COLUMN action_type TYPE VARCHAR(100);

ALTER TABLE public.system_audit_logs
    DROP CONSTRAINT IF EXISTS chk_audit_action;

ALTER TABLE public.system_audit_logs
    ADD CONSTRAINT chk_audit_action CHECK (
        action_type IN (
            'INSERT', 'UPDATE', 'DELETE', 'DDL', 'AUTH', 'SECURITY',
            'ACCESS_DENIED', 'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'LOGOUT',
            'ACCOUNT_CREATED', 'ACCOUNT_STATUS_CHANGED', 'PASSWORD_RESET',
            'ROLE_CHANGED', 'SQL_EXECUTION', 'SQL_EXECUTION_FAILED'
        )
    );

-- The function runs with dba_admin's privileges so application DML can be
-- audited without granting app_readwrite direct INSERT access to audit logs.
-- session_user records the actual database login; app.current_user is set
-- transaction-locally by the trusted backend when it executes a statement.
CREATE OR REPLACE FUNCTION public.capture_row_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    v_old_values JSONB := NULL;
    v_new_values JSONB := NULL;
    v_record JSONB;
    v_pk_column TEXT;
    v_record_id TEXT;
    v_application_user TEXT;
BEGIN
    v_pk_column := CASE TG_TABLE_NAME
        WHEN 'departments' THEN 'department_id'
        WHEN 'staff' THEN 'staff_id'
        WHEN 'citizens' THEN 'citizen_id'
        WHEN 'businesses' THEN 'business_id'
        WHEN 'business_permits' THEN 'permit_id'
        WHEN 'complaints' THEN 'complaint_id'
        WHEN 'service_requests' THEN 'request_id'
        WHEN 'facilities' THEN 'facility_id'
        WHEN 'assets' THEN 'asset_id'
        ELSE NULL
    END;

    IF v_pk_column IS NULL THEN
        RAISE EXCEPTION 'No audit primary-key mapping exists for table %', TG_TABLE_NAME;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_new_values := to_jsonb(NEW);
        v_record := v_new_values;
    ELSIF TG_OP = 'UPDATE' THEN
        v_old_values := to_jsonb(OLD);
        v_new_values := to_jsonb(NEW);
        v_record := v_new_values;
    ELSIF TG_OP = 'DELETE' THEN
        v_old_values := to_jsonb(OLD);
        v_record := v_old_values;
    ELSE
        RAISE EXCEPTION 'Unsupported audit operation: %', TG_OP;
    END IF;

    v_record_id := v_record ->> v_pk_column;
    v_application_user := NULLIF(
        pg_catalog.current_setting('app.current_user', TRUE),
        ''
    );

    INSERT INTO public.system_audit_logs (
        table_name,
        record_id,
        action_type,
        old_values,
        new_values,
        database_user,
        application_user,
        client_ip,
        query_text,
        status
    )
    VALUES (
        TG_TABLE_NAME,
        v_record_id,
        TG_OP,
        v_old_values,
        v_new_values,
        session_user,
        v_application_user,
        pg_catalog.inet_client_addr(),
        NULL,
        'SUCCESS'
    );

    -- AFTER triggers ignore the returned row.
    RETURN NULL;
END;
$function$;

ALTER FUNCTION public.capture_row_audit() OWNER TO dba_admin;
REVOKE ALL ON FUNCTION public.capture_row_audit()
    FROM PUBLIC, audit_readonly;
GRANT EXECUTE ON FUNCTION public.capture_row_audit() TO app_readwrite;

-- Recreate triggers idempotently on all nine operational tables.
DROP TRIGGER IF EXISTS trg_audit_departments ON public.departments;
CREATE TRIGGER trg_audit_departments
AFTER INSERT OR UPDATE OR DELETE ON public.departments
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_staff ON public.staff;
CREATE TRIGGER trg_audit_staff
AFTER INSERT OR UPDATE OR DELETE ON public.staff
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_citizens ON public.citizens;
CREATE TRIGGER trg_audit_citizens
AFTER INSERT OR UPDATE OR DELETE ON public.citizens
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_businesses ON public.businesses;
CREATE TRIGGER trg_audit_businesses
AFTER INSERT OR UPDATE OR DELETE ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_business_permits ON public.business_permits;
CREATE TRIGGER trg_audit_business_permits
AFTER INSERT OR UPDATE OR DELETE ON public.business_permits
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_complaints ON public.complaints;
CREATE TRIGGER trg_audit_complaints
AFTER INSERT OR UPDATE OR DELETE ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_service_requests ON public.service_requests;
CREATE TRIGGER trg_audit_service_requests
AFTER INSERT OR UPDATE OR DELETE ON public.service_requests
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_facilities ON public.facilities;
CREATE TRIGGER trg_audit_facilities
AFTER INSERT OR UPDATE OR DELETE ON public.facilities
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

DROP TRIGGER IF EXISTS trg_audit_assets ON public.assets;
CREATE TRIGGER trg_audit_assets
AFTER INSERT OR UPDATE OR DELETE ON public.assets
FOR EACH ROW EXECUTE FUNCTION public.capture_row_audit();

-- Direct access to the raw audit table is reserved for dba_admin.
REVOKE ALL PRIVILEGES ON TABLE public.system_audit_logs
    FROM app_readwrite, audit_readonly;

COMMIT;
