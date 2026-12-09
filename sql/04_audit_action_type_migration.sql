-- ==============================================================================
-- PROJECT SENTINEL: 04_audit_action_type_migration.sql
-- Description: Migration to expand system_audit_logs.action_type from
--              VARCHAR(20) to VARCHAR(100) and preserve all existing audit logs.
-- Target DB:   Supabase / PostgreSQL 15+
-- ==============================================================================

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 04_audit_action_type_migration...';

    -- 1. Alter column length to VARCHAR(100) without dropping existing data
    ALTER TABLE public.system_audit_logs 
        ALTER COLUMN action_type TYPE VARCHAR(100);

    -- 2. Ensure constraint allows all current and planned audit event types
    ALTER TABLE public.system_audit_logs 
        DROP CONSTRAINT IF EXISTS chk_audit_action;

    ALTER TABLE public.system_audit_logs 
        ADD CONSTRAINT chk_audit_action CHECK (
            action_type IN (
                'INSERT', 'UPDATE', 'DELETE', 'DDL', 'AUTH', 'SECURITY', 'ACCESS_DENIED',
                'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'LOGOUT', 'ACCOUNT_CREATED',
                'ACCOUNT_STATUS_CHANGED', 'PASSWORD_RESET', 'ROLE_CHANGED',
                'SQL_EXECUTION', 'SQL_EXECUTION_FAILED'
            )
        );

    RAISE NOTICE 'Migration 04_audit_action_type_migration completed successfully: action_type is now VARCHAR(100).';
END $$;
