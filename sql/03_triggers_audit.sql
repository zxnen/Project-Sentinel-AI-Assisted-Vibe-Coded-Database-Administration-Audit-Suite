-- ==============================================================================
-- PROJECT SENTINEL: 03_triggers_audit.sql
-- Course: COMP 018 - Database Administration | PUP Unisan Campus
-- Instructor: Ryan P. Villalon
-- Domain: Municipal Public Services System (10 tables, 3NF)
-- Phase: 2, Session 3 — Audit Triggers & Concurrency
-- Depends on: sql/01_schema_rbac.sql (creates the 10 tables, the 3 roles,
--   and public.system_audit_logs). Run 01 first, then this file.
--   psql "$DATABASE_URL" -f sql/01_schema_rbac.sql
--   psql "$DATABASE_URL" -f sql/03_triggers_audit.sql
--
-- What the official guide requires (FOR_DISTRIBUTION_-_COMP_018 guide):
--   * system_audit_logs table
--   * BEFORE / AFTER UPDATE / DELETE triggers recording table_name,
--     action_type, old/new values, changed_by_user, timestamp
--   * READ COMMITTED vs REPEATABLE READ concurrency tests
--
-- Version: v2, 2026-11-28 — identity fix. v1 used one SECURITY DEFINER
--   function and logged every actor as dba_admin; v2 splits identity
--   capture (invoker trigger) from writing (definer writer) and records
--   login_user, effective_role and application_user separately, with
--   spoofing guards. See Section 2 and design decision 6.
--
-- How this file maps to the guide:
--   * Section 1 — system_audit_logs, kept byte-compatible with 01 so
--     re-running this file never drops or alters the live audit table.
--     changed_by_user in the guide = login_user + effective_role +
--     application_user (see Section 2). timestamp = the timestamp column.
--   * Section 2 — two audit functions: log_audit_change() (trigger,
--     SECURITY INVOKER, captures identity) and write_audit_row()
--     (writer, SECURITY DEFINER, writes with guards).
--   * Section 3 — AFTER INSERT / UPDATE / DELETE audit triggers on all
--     9 operational tables. No trigger on system_audit_logs itself,
--     otherwise logging a log row would recurse forever.
--   * Section 4 — two BEFORE guard triggers (real business rules, not
--     decoration): approved permit numbers are immutable, and a citizen
--     with live permits / complaints / service requests cannot be deleted.
--     The FKs in 01 already enforce ON DELETE RESTRICT; these give a
--     clear, human-readable error before Postgres reports the FK error.
--   * Section 5 — hardening: only dba_admin (the function owner) can
--     write audit rows. app_readwrite gets NO write access to the audit
--     table at all — the trigger writes through SECURITY DEFINER instead.
--     audit_readonly cannot read raw audit rows at all — only the scrubbed
--     vw_audit_log_compliance view (04). Nobody except dba_admin can
--     UPDATE or DELETE an audit row, so history cannot be rewritten.
--   * Section 6 — verification queries. Run them after this file.
--   * Section 7 — concurrency tests (READ COMMITTED vs REPEATABLE READ),
--     as a two-session script in comments. They need two psql sessions,
--     so they cannot run inside this single file.
--
-- Design decisions worth defending on Dec 9:
--   1. ONE generic function, not 9 copies. TG_TABLE_NAME / TG_OP tell
--      the function which table and operation fired it, so a fix in one
--      place fixes all 9 tables. Copy-pasted trigger functions drift.
--   2. TWO LAYERS + locked search_path. The trigger (SECURITY INVOKER)
--      captures identity as the operator; the writer (SECURITY DEFINER,
--      owned by dba_admin) performs the INSERT, because app_readwrite
--      has no INSERT grant on the audit table and without this the
--      trigger would fail every write. search_path is pinned to
--      (public, pg_temp) in both, so a malicious schema cannot shadow
--      the audit table with a trojan function/table. The writer only
--      accepts calls from inside a trigger (pg_trigger_depth() >= 1)
--      and re-verifies session_user and the app actor itself.
--   3. Fail-closed. The function has NO exception handler that swallows
--      errors. If the audit INSERT fails, the business change fails too.
--      A change that happens without an audit row is worse than a
--      change that is rejected — silent unaudited writes defeat the
--      whole point of Sentinel.
--   4. No-op UPDATEs are not logged. OLD and NEW are compared with
--      updated_at excluded, because the BEFORE timestamp trigger in 01
--      bumps updated_at on every UPDATE — comparing whole rows would
--      make every unchanged "save" look like a real change. A real
--      UPDATE still differs on its other columns and IS logged.
--   5. old_values / new_values are full-row JSONB (to_jsonb), not a
--      hand-picked column list. If a column is added later, the audit
--      still captures it with no code change.
--   6. IDENTITY: three columns because one cannot tell the truth.
--      session_user is the authenticated login and cannot be spoofed
--      (SET ROLE and SECURITY DEFINER never change it). effective_user
--      is the role that ran the statement, captured in invoker context
--      before the definer switch. application_user is an app claim:
--      it is validated against ACTIVE staff emails, unknown names are
--      stored as NULL + UNVERIFIED_ACTOR, and it is never allowed to
--      stand alone — session_user sits beside it on every row. The
--      residual risk is stated in Section 2, not hidden: with one
--      shared app login, the database cannot prove WHICH app user a
--      claim belongs to; per-user database logins (or Supabase Auth
--      JWTs) are the real fix, and identity_status marks every row
--      with how much its app attribution can be trusted.
--
-- Supabase note: Supabase Postgres is the same engine, but the role
--   names differ. If you deploy there, run this as the postgres user
--   and replace dba_admin with postgres in Section 5, or keep the
--   DO blocks — they check pg_roles first and skip missing roles.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SYSTEM_AUDIT_LOGS — kept identical to 01_schema_rbac.sql
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_audit_logs (
    audit_id BIGSERIAL PRIMARY KEY,
    table_name VARCHAR(50) NOT NULL,
    record_id VARCHAR(100),
    action_type VARCHAR(20) NOT NULL,
    old_values JSONB,
    new_values JSONB,
    database_user VARCHAR(50) NOT NULL DEFAULT CURRENT_USER,
    -- v2 identity columns (see Section 2). database_user is kept for
    -- backward compatibility with 01 and always equals login_user.
    -- Named login_user / effective_role, NOT session_user /
    -- current_user: both of those are reserved keywords in Postgres
    -- and cannot be used as bare column names (v2 failed to load
    -- until this rename — caught by live test 2026-11-28).
    login_user VARCHAR(50),
    effective_role VARCHAR(50),
    application_user VARCHAR(100),
    identity_status VARCHAR(20) NOT NULL DEFAULT 'NO_APP_ACTOR',
    client_ip INET,
    query_text TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    CONSTRAINT chk_audit_action CHECK (action_type IN ('INSERT', 'UPDATE', 'DELETE', 'DDL', 'AUTH', 'SECURITY', 'ACCESS_DENIED')),
    CONSTRAINT chk_identity_status CHECK (identity_status IN ('NO_APP_ACTOR', 'VERIFIED', 'UNVERIFIED_ACTOR'))
);

-- 01 created this table WITHOUT the v2 identity columns, so a plain
-- CREATE TABLE IF NOT EXISTS above does nothing on a Phase 1 database.
-- These ALTERs are what actually add the columns there (idempotent).
ALTER TABLE public.system_audit_logs
    ADD COLUMN IF NOT EXISTS login_user VARCHAR(50),
    ADD COLUMN IF NOT EXISTS effective_role VARCHAR(50),
    ADD COLUMN IF NOT EXISTS identity_status VARCHAR(20) NOT NULL DEFAULT 'NO_APP_ACTOR';
-- ADD CONSTRAINT has no IF NOT EXISTS in Postgres, so guard it manually.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.system_audit_logs'::regclass
           AND conname = 'chk_identity_status'
    ) THEN
        ALTER TABLE public.system_audit_logs
            ADD CONSTRAINT chk_identity_status
            CHECK (identity_status IN ('NO_APP_ACTOR', 'VERIFIED', 'UNVERIFIED_ACTOR'));
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_audit_table_timestamp
    ON public.system_audit_logs(table_name, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_record_timestamp
    ON public.system_audit_logs(record_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_login_timestamp
    ON public.system_audit_logs(login_user, timestamp DESC);

-- ------------------------------------------------------------------------------
-- 2. IDENTITY-AWARE AUDIT — TWO LAYERS (v2, 2026-11-28)
-- ------------------------------------------------------------------------------
-- The v1 design had one SECURITY DEFINER function that did everything.
-- That lost the actor: inside a SECURITY DEFINER function, current_user
-- is ALWAYS the function owner (dba_admin), so every audit row falsely
-- said dba_admin did it. (Caught by live test 2026-11-28.)
--
-- The fix splits capture from writing, because Postgres only lets you
-- observe each identity in one place:
--
--   Layer 1 — public.log_audit_change(): the TRIGGER function, SECURITY
--   INVOKER (runs as whoever fired the trigger). This is the ONLY place
--   the operator's effective role can be observed: here current_user is
--   the role that ran the statement (app_readwrite, or dba_admin if a
--   DBA did it directly, or a SET ROLE target). It captures all three
--   identities and hands them to Layer 2.
--
--   Layer 2 — public.write_audit_row(): the WRITER, SECURITY DEFINER
--   (owned by dba_admin). Only it touches system_audit_logs, because
--   app_readwrite has no INSERT grant on that table. It re-checks
--   everything it can verify itself instead of trusting its arguments:
--     * session_user: recomputed here and compared to the argument.
--       A caller cannot claim a different login — mismatch = error.
--     * application_user: re-validated against public.staff here.
--       A caller cannot smuggle an unverified name past this check.
--     * pg_trigger_depth(): must be >= 1. A direct call from psql or
--       an app (depth 0) is rejected, so the writer cannot be used as
--       a free-form "write any audit row I like" API.
--     * effective_user: CANNOT be re-verified here — inside this
--       function current_user is dba_admin by definition. It is
--       trusted only because the sole legitimate caller is Layer 1,
--       and Layer 1 can only be reached by firing a real trigger.
--       That reachability is itself guarded: app roles have no CREATE
--       ON SCHEMA public and no TRIGGER privilege on any table, so
--       they cannot build a forged trigger to call the writer with
--       a lying effective_user. This residual trust is documented,
--       not hidden — see design decision 6 in the header.
--
-- The three identities, and what each one means:
--   login_user       — session_user: who AUTHENTICATED this connection.
--                      Set by login, never changed by SET ROLE or
--                      SECURITY DEFINER. This is the one column that
--                      cannot be spoofed.
--   effective_role   — current_user at trigger time: what ROLE ran the
--                      statement. Differs from login_user after SET
--                      ROLE, e.g. postgres -> SET ROLE app_readwrite.
--   application_user — who the APPLICATION claims is logged into
--                      Sentinel (sentinel.app_user GUC). A claim, not
--                      an authentication: see "Can the app actor be
--                      spoofed?" below.
--   database_user    — legacy column from 01, kept = login_user.
--   identity_status  — NO_APP_ACTOR (no app claim made), VERIFIED (the
--                      claimed app user is an ACTIVE staff email),
--                      UNVERIFIED_ACTOR (a claim was made but matches
--                      no active staff email; application_user is then
--                      stored as NULL so the lie is not preserved).
--
-- Can the app actor be spoofed?
--   Yes, partly — and the honest answer matters more than a fake fix.
--   Anyone who can run SQL as app_readwrite can run
--     SET LOCAL sentinel.app_user = 'someone.else@unisan.gov.ph';
--   No database check can prove the caller IS that person, because the
--   whole application shares ONE database login (app_readwrite). The
--   staff-table check only proves the claimed person EXISTS and is
--   active. So this design does three things instead of pretending:
--     1. It never lets a spoofed claim stand alone: session_user is
--        always recorded beside it, and session_user cannot lie. An
--        auditor who sees application_user = 'maria.clerk@...'
--        next to session_user = 'app_readwrite' knows the attribution
--        came from the app, not from the database login.
--     2. It refuses to preserve claims for people who do not exist:
--        unknown names are stored as NULL + UNVERIFIED_ACTOR, so a
--        typo or an invented name cannot pollute the trail.
--     3. It documents the real fix: per-user database logins (or
--        Supabase Auth, where the app passes auth.uid() and the
--        database checks the JWT instead of a self-asserted string).
--        Until Sentinel has that, application_user is evidence, not
--        proof — and the audit row says so via identity_status.
-- ------------------------------------------------------------------------------

-- Layer 2 — WRITER (SECURITY DEFINER). Called only by Layer 1.
CREATE OR REPLACE FUNCTION public.write_audit_row(
    p_table_name     TEXT,
    p_record_id      TEXT,
    p_action_type    TEXT,
    p_old_values     JSONB,
    p_new_values     JSONB,
    p_session_user   TEXT,
    p_effective_user TEXT,
    p_application_user TEXT,
    p_identity_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_app_user TEXT := p_application_user;
    v_status   TEXT := p_identity_status;
BEGIN
    -- Guard 1: only callable from inside a trigger. Direct calls from
    -- psql, an app, or any non-trigger context run at depth 0.
    IF pg_trigger_depth() = 0 THEN
        RAISE EXCEPTION 'write_audit_row() may only be called from an audit trigger (direct calls forbidden)'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Guard 2: the claimed login must be the real login. session_user
    -- is unaffected by SECURITY DEFINER, so recompute it here.
    IF p_session_user IS DISTINCT FROM session_user THEN
        RAISE EXCEPTION 'audit identity mismatch: caller claims session_user %, actual session is %',
            p_session_user, session_user
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Guard 3: re-validate the app actor here, as dba_admin, instead of
    -- trusting Layer 1's verdict. Unknown or inactive staff emails are
    -- not preserved: store NULL and flag the row.
    IF v_app_user IS NULL THEN
        v_status := 'NO_APP_ACTOR';
    ELSIF NOT EXISTS (
        SELECT 1 FROM public.staff
         WHERE email = v_app_user AND is_active
    ) THEN
        v_app_user := NULL;
        v_status := 'UNVERIFIED_ACTOR';
    ELSE
        v_status := 'VERIFIED';
    END IF;

    INSERT INTO public.system_audit_logs (
        table_name, record_id, action_type,
        old_values, new_values,
        database_user, login_user, effective_role,
        application_user, identity_status,
        client_ip, query_text, timestamp, status
    ) VALUES (
        p_table_name, p_record_id, p_action_type,
        p_old_values, p_new_values,
        session_user, session_user, p_effective_user,
        v_app_user, v_status,
        inet_client_addr(), current_query(),
        CURRENT_TIMESTAMP, 'SUCCESS'
    );
END;
$$;

-- Layer 1 — TRIGGER (SECURITY INVOKER). Captures identity, then writes.
CREATE OR REPLACE FUNCTION public.log_audit_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_record_id TEXT;
    v_old       JSONB;
    v_new       JSONB;
    v_app_user  TEXT;
    v_status    TEXT;
    v_pk_col    TEXT;
BEGIN
    -- Which column is this table's primary key? The 9 tables each name
    -- it differently (department_id, staff_id, citizen_id, business_id,
    -- permit_id, complaint_id, request_id, facility_id, asset_id).
    v_pk_col := CASE TG_TABLE_NAME
        WHEN 'departments'      THEN 'department_id'
        WHEN 'staff'            THEN 'staff_id'
        WHEN 'citizens'         THEN 'citizen_id'
        WHEN 'businesses'       THEN 'business_id'
        WHEN 'business_permits' THEN 'permit_id'
        WHEN 'complaints'       THEN 'complaint_id'
        WHEN 'service_requests' THEN 'request_id'
        WHEN 'facilities'       THEN 'facility_id'
        WHEN 'assets'           THEN 'asset_id'
        ELSE NULL
    END;

    -- The row as it was / as it will be. For DELETE there is no NEW row,
    -- for INSERT there is no OLD row. COALESCE picks whichever exists
    -- to read the primary key out of.
    IF TG_OP = 'DELETE' THEN
        v_old := to_jsonb(OLD);
        v_new := NULL;
        v_record_id := to_jsonb(OLD) ->> v_pk_col;
    ELSIF TG_OP = 'UPDATE' THEN
        -- No-op UPDATE: nothing actually changed, do not flood the log.
        -- updated_at is excluded from the comparison on purpose: the
        -- BEFORE timestamp trigger in 01 bumps it on EVERY update, so
        -- comparing whole rows would make every "no-op" look like a
        -- change. (Caught by live test 2026-11-28: a same-value UPDATE
        -- was logged before this exclusion was added.)
        IF (to_jsonb(OLD) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'updated_at') THEN
            RETURN NEW;
        END IF;
        v_old := to_jsonb(OLD);
        v_new := to_jsonb(NEW);
        v_record_id := to_jsonb(NEW) ->> v_pk_col;
    ELSE -- INSERT
        v_old := NULL;
        v_new := to_jsonb(NEW);
        v_record_id := to_jsonb(NEW) ->> v_pk_col;
    END IF;

    -- Who did it, at the application level? The app should run, once per
    -- transaction, e.g.:
    --   SET LOCAL sentinel.app_user = 'maria.clerk@unisan.gov.ph';
    -- The name is sentinel.app_user, not app.current_user: current_user
    -- is a reserved keyword and Postgres rejects it unquoted in SET.
    -- The value is a CLAIM (see the spoofing note above), validated
    -- against active staff emails in Layer 2. If the app does not set
    -- it, application_user stays NULL — the audit never depends on the
    -- app remembering to identify itself.
    v_app_user := NULLIF(current_setting('sentinel.app_user', true), '');
    IF v_app_user IS NULL THEN
        v_status := 'NO_APP_ACTOR';
    ELSIF EXISTS (SELECT 1 FROM public.staff WHERE email = v_app_user AND is_active) THEN
        v_status := 'VERIFIED';
    ELSE
        v_status := 'UNVERIFIED_ACTOR';
    END IF;

    -- Identity snapshot, taken HERE in invoker context, where both
    -- session_user (the login) and current_user (the effective role)
    -- are still the operator's own. Inside Layer 2, current_user
    -- would already be dba_admin.
    PERFORM public.write_audit_row(
        TG_TABLE_NAME, v_record_id, TG_OP,
        v_old, v_new,
        session_user, current_user,
        v_app_user, v_status
    );

    -- AFTER triggers ignore the return value, but RETURN NEW / OLD keeps
    -- this function usable as a BEFORE trigger too, if ever needed.
    RETURN COALESCE(NEW, OLD);
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. AFTER AUDIT TRIGGERS — one per operational table, all three operations
--    (No trigger on system_audit_logs: logging a log row would recurse.)
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_audit_departments      ON public.departments;
CREATE TRIGGER trg_audit_departments
AFTER INSERT OR UPDATE OR DELETE ON public.departments
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_staff            ON public.staff;
CREATE TRIGGER trg_audit_staff
AFTER INSERT OR UPDATE OR DELETE ON public.staff
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_citizens         ON public.citizens;
CREATE TRIGGER trg_audit_citizens
AFTER INSERT OR UPDATE OR DELETE ON public.citizens
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_businesses       ON public.businesses;
CREATE TRIGGER trg_audit_businesses
AFTER INSERT OR UPDATE OR DELETE ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_business_permits ON public.business_permits;
CREATE TRIGGER trg_audit_business_permits
AFTER INSERT OR UPDATE OR DELETE ON public.business_permits
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_complaints       ON public.complaints;
CREATE TRIGGER trg_audit_complaints
AFTER INSERT OR UPDATE OR DELETE ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_service_requests ON public.service_requests;
CREATE TRIGGER trg_audit_service_requests
AFTER INSERT OR UPDATE OR DELETE ON public.service_requests
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_facilities       ON public.facilities;
CREATE TRIGGER trg_audit_facilities
AFTER INSERT OR UPDATE OR DELETE ON public.facilities
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

DROP TRIGGER IF EXISTS trg_audit_assets           ON public.assets;
CREATE TRIGGER trg_audit_assets
AFTER INSERT OR UPDATE OR DELETE ON public.assets
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();

-- ------------------------------------------------------------------------------
-- 4. BEFORE GUARD TRIGGERS — business rules enforced before the change lands
-- ------------------------------------------------------------------------------

-- 4a. An APPROVED permit is a legal instrument: its number can never change.
CREATE OR REPLACE FUNCTION public.guard_approved_permit_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.permit_status = 'APPROVED'
       AND NEW.permit_number IS DISTINCT FROM OLD.permit_number THEN
        RAISE EXCEPTION 'Approved permit %: permit_number is immutable (was %, tried %)',
            OLD.permit_id, OLD.permit_number, NEW.permit_number
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_permit_immutable ON public.business_permits;
CREATE TRIGGER trg_guard_permit_immutable
BEFORE UPDATE ON public.business_permits
FOR EACH ROW EXECUTE FUNCTION public.guard_approved_permit_immutable();

-- 4b. A citizen with live municipal records cannot be deleted, even if
--     someone bypasses the app. The FKs in 01 enforce ON DELETE RESTRICT
--     as a backstop; this fires first with a readable error.
CREATE OR REPLACE FUNCTION public.guard_citizen_has_live_records()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_permits INT;
    v_complaints INT;
    v_requests INT;
BEGIN
    SELECT count(*) INTO v_permits
      FROM public.business_permits WHERE citizen_id = OLD.citizen_id;
    SELECT count(*) INTO v_complaints
      FROM public.complaints WHERE citizen_id = OLD.citizen_id;
    SELECT count(*) INTO v_requests
      FROM public.service_requests WHERE citizen_id = OLD.citizen_id;

    IF v_permits > 0 OR v_complaints > 0 OR v_requests > 0 THEN
        RAISE EXCEPTION 'Citizen % cannot be deleted: % permit(s), % complaint(s), % service request(s) on file. Municipal records are retained, not purged.',
            OLD.citizen_id, v_permits, v_complaints, v_requests
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_citizen_delete ON public.citizens;
CREATE TRIGGER trg_guard_citizen_delete
BEFORE DELETE ON public.citizens
FOR EACH ROW EXECUTE FUNCTION public.guard_citizen_has_live_records();

-- ------------------------------------------------------------------------------
-- 5. HARDENING — audit history is append-only for everyone but dba_admin
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dba_admin') THEN
        ALTER FUNCTION public.log_audit_change() OWNER TO dba_admin;
        ALTER FUNCTION public.write_audit_row(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT, TEXT, TEXT) OWNER TO dba_admin;
        ALTER FUNCTION public.guard_approved_permit_immutable() OWNER TO dba_admin;
        ALTER FUNCTION public.guard_citizen_has_live_records() OWNER TO dba_admin;
        ALTER TABLE public.system_audit_logs OWNER TO dba_admin;
    END IF;
END
$$;

-- The writer is powerful (it runs as dba_admin), so its EXECUTE grant
-- is the opposite of the default: revoked from PUBLIC, granted only to
-- the roles whose writes legitimately fire audit triggers. Everyone
-- else cannot even call it — and even a grantee calling it directly
-- hits the pg_trigger_depth() guard in Section 2. The trigger function
-- itself stays executable by PUBLIC (the default): a trigger cannot
-- fire for a role that may not execute its function.
REVOKE EXECUTE ON FUNCTION public.write_audit_row(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readwrite') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.write_audit_row(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT, TEXT, TEXT) TO app_readwrite';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dba_admin') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.write_audit_row(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT, TEXT, TEXT) TO dba_admin';
    END IF;
END
$$;
GRANT EXECUTE ON FUNCTION public.log_audit_change() TO PUBLIC;

-- Nobody writes audit rows directly — only the SECURITY DEFINER writer does.
REVOKE INSERT, UPDATE, DELETE ON public.system_audit_logs FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readwrite') THEN
        REVOKE INSERT, UPDATE, DELETE ON public.system_audit_logs FROM app_readwrite;
        -- app_readwrite must not even SELECT the audit trail.
        REVOKE SELECT ON public.system_audit_logs FROM app_readwrite;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_readonly') THEN
        REVOKE INSERT, UPDATE, DELETE ON public.system_audit_logs FROM audit_readonly;
        -- audit_readonly must NOT read raw audit payloads (old/new JSONB can
        -- contain PII). It reads the scrubbed vw_audit_log_compliance view
        -- from 04_views_masking.sql instead. Verified live 2026-12-09: the
        -- app RBAC verifier expects raw access = false for this role.
        REVOKE SELECT ON public.system_audit_logs FROM audit_readonly;
    END IF;
END
$$;

-- ------------------------------------------------------------------------------
-- 6. VERIFICATION QUERIES — run these after the file, expect 9 audit triggers
--    + 2 guard triggers, and 0 rows in the audit log until you change data.
-- ------------------------------------------------------------------------------
-- SELECT trigger_name, event_object_table,
--        string_agg(event_manipulation, ', ' ORDER BY event_manipulation) AS events
--   FROM information_schema.triggers
--  WHERE trigger_schema = 'public'
--    AND trigger_name LIKE 'trg_%'
--  GROUP BY trigger_name, event_object_table
--  ORDER BY event_object_table, trigger_name;
--
-- SELECT count(*) AS audit_rows FROM public.system_audit_logs;
--
-- -- Quick smoke test (run in a TEST database, never production):
-- --   1. INSERT a department, UPDATE it, DELETE it.
-- --   2. SELECT table_name, action_type, record_id, database_user, timestamp
-- --        FROM public.system_audit_logs ORDER BY audit_id DESC LIMIT 3;
-- --      Expect 3 rows: INSERT, UPDATE, DELETE, in that order.
-- --   3. INSERT a citizen + a business_permit for them, then try to
-- --      DELETE the citizen. Expect the guard error from Section 4b,
-- --      and NO audit row for the failed delete (the change never landed).

-- ------------------------------------------------------------------------------
-- 7. CONCURRENCY TESTS — READ COMMITTED vs REPEATABLE READ (two sessions)
--    Run in psql. Session A and Session B are two separate connections.
--    Use a test row first:
--      INSERT INTO public.business_permits
--        (business_id, citizen_id, permit_number, permit_type, fee_amount,
--         payment_status, permit_status)
--      VALUES ('<business uuid>', '<citizen uuid>',
--              'BP-2026-000001', 'NEW', 1500.00, 'PENDING', 'SUBMITTED')
--      RETURNING permit_id;
--
--    TEST 1 — Lost update (default READ COMMITTED):
--      A: BEGIN; -- default isolation is READ COMMITTED
--      A: UPDATE public.business_permits SET fee_amount = 2000.00
--            WHERE permit_number = 'BP-2026-000001';
--      B: BEGIN;
--      B: UPDATE public.business_permits SET fee_amount = 2500.00
--            WHERE permit_number = 'BP-2026-000001';  -- BLOCKS until A ends
--      A: COMMIT;  -- B unblocks, re-reads the row, overwrites with 2500.00
--      B: COMMIT;
--      -- Result: final fee = 2500.00. A's 2000.00 is silently lost.
--      -- The audit log is the proof: two UPDATE rows for the same
--      -- permit_id, old 1500 -> 2000, then 2000 -> 2500. Nothing was
--      -- hidden, but READ COMMITTED does NOT protect against lost updates.
--
--    TEST 2 — Same test under REPEATABLE READ (the fix):
--      A: BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;
--      A: UPDATE public.business_permits SET fee_amount = 2000.00
--            WHERE permit_number = 'BP-2026-000001';
--      B: BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;
--      B: UPDATE public.business_permits SET fee_amount = 2500.00
--            WHERE permit_number = 'BP-2026-000001';  -- BLOCKS until A ends
--      A: COMMIT;
--      B: COMMIT;  -- Expected: ERROR 40001 could not serialize access
--      --   due to concurrent update. B must retry its transaction.
--      -- Result: final fee stays 2000.00, no silent overwrite.
--      -- The audit log shows only A's UPDATE — B's never landed.
--
--    TEST 3 — Non-repeatable read (why the level matters for reports):
--      A: BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;
--      A: SELECT fee_amount FROM public.business_permits
--            WHERE permit_number = 'BP-2026-000001';  -- reads 1500.00
--      B: BEGIN; UPDATE ... SET fee_amount = 9999.00 ...; COMMIT;
--      A: SELECT fee_amount FROM public.business_permits
--            WHERE permit_number = 'BP-2026-000001';  -- still 1500.00
--      A: COMMIT;
--      -- Under READ COMMITTED the second SELECT would read 9999.00.
--      -- Under REPEATABLE READ the snapshot is frozen at BEGIN, so a
--      -- report run inside one transaction cannot change mid-report.
--
--    When to use which (for the defense):
--      * READ COMMITTED (default): day-to-day app writes. Cheaper, and
--        the audit log catches what happened afterwards.
--      * REPEATABLE READ: money writes (fee_amount, penalty_amount) and
--        any multi-step operation where two clerks must not overwrite
--        each other. The app must catch error 40001 and retry.
-- ------------------------------------------------------------------------------
