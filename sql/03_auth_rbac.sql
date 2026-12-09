-- ==============================================================================
-- PROJECT SENTINEL: 03_auth_rbac.sql
-- Description: Production-ready Authentication, Sessions, and Role-Based
--              Access Control (RBAC) tables for Project Sentinel.
-- ==============================================================================

-- 1. Create app_users table
CREATE TABLE IF NOT EXISTS public.app_users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    salt VARCHAR(64) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(30) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMPTZ,
    CONSTRAINT chk_app_user_role CHECK (role IN (
        'system_developer',
        'dba_admin',
        'auditor',
        'application_user',
        'general_user'
    ))
);

-- 2. Create app_sessions table for server-side session management
CREATE TABLE IF NOT EXISTS public.app_sessions (
    session_id VARCHAR(128) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES public.app_users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL,
    last_activity TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    client_ip INET,
    user_agent TEXT
);

-- 3. Expand system_audit_logs column length and check constraint to support security and auth events
DO $$
BEGIN
    -- Alter action_type to VARCHAR(100) to support descriptive event names (e.g. ACCOUNT_STATUS_CHANGED)
    ALTER TABLE public.system_audit_logs ALTER COLUMN action_type TYPE VARCHAR(100);

    ALTER TABLE public.system_audit_logs DROP CONSTRAINT IF EXISTS chk_audit_action;
    ALTER TABLE public.system_audit_logs ADD CONSTRAINT chk_audit_action CHECK (
        action_type IN (
            'INSERT', 'UPDATE', 'DELETE', 'DDL', 'AUTH', 'SECURITY', 'ACCESS_DENIED',
            'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'LOGOUT', 'ACCOUNT_CREATED',
            'ACCOUNT_STATUS_CHANGED', 'PASSWORD_RESET', 'ROLE_CHANGED',
            'SQL_EXECUTION', 'SQL_EXECUTION_FAILED'
        )
    );
END $$;

-- 4. Create Indexes
CREATE INDEX IF NOT EXISTS idx_app_users_username ON public.app_users(username);
CREATE INDEX IF NOT EXISTS idx_app_users_role ON public.app_users(role);
CREATE INDEX IF NOT EXISTS idx_app_sessions_user_id ON public.app_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_app_sessions_expires_at ON public.app_sessions(expires_at);

-- 5. Attach timestamp trigger to app_users
DROP TRIGGER IF EXISTS trg_update_timestamp_app_users ON public.app_users;
CREATE TRIGGER trg_update_timestamp_app_users
BEFORE UPDATE ON public.app_users
FOR EACH ROW
EXECUTE FUNCTION update_timestamp_column();

-- 6. Permissions and Ownership (Least-Privilege)
ALTER TABLE public.app_users OWNER TO dba_admin;
ALTER TABLE public.app_sessions OWNER TO dba_admin;

REVOKE ALL PRIVILEGES ON TABLE public.app_users, public.app_sessions
FROM app_readwrite, audit_readonly;

GRANT SELECT, INSERT, UPDATE ON public.app_users TO app_readwrite;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_sessions TO app_readwrite;

-- Authentication records contain password hashes and salts. They are not
-- part of the auditor's reporting surface.
REVOKE ALL PRIVILEGES ON TABLE public.app_users, public.app_sessions
FROM audit_readonly;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
