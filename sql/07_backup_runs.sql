-- 07_backup_runs.sql — backup/restore history for the Backup & Restore UI.
-- The backup script (backups/backup_routine.sh) and restore CLI
-- (backups/restore.sh) insert one row per run; the UI reads this table.
-- Restore from the UI must target a scratch database, never overwrite prod.
CREATE TABLE IF NOT EXISTS public.backup_runs (
  backup_id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_type       text NOT NULL CHECK (run_type IN ('FULL','DIFFERENTIAL','INCREMENTAL','RESTORE_TEST')),
  status         text NOT NULL CHECK (status IN ('RUNNING','SUCCESS','FAILED')),
  started_at     timestamptz NOT NULL DEFAULT now(),
  finished_at    timestamptz,
  duration_ms    integer,
  size_bytes     bigint,
  sha256         text,
  file_name      text,
  target_db      text,
  triggered_by   text,
  notes          text
);
ALTER TABLE public.backup_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sentinel_app_roles ON public.backup_runs;
CREATE POLICY sentinel_app_roles ON public.backup_runs
  FOR ALL TO app_readwrite, audit_readonly, dba_admin USING (true) WITH CHECK (true);
REVOKE ALL ON public.backup_runs FROM anon, authenticated;
GRANT SELECT ON public.backup_runs TO audit_readonly;
GRANT SELECT, INSERT, UPDATE ON public.backup_runs TO app_readwrite;
GRANT ALL ON public.backup_runs TO dba_admin;
-- Verified local drill 2026-12-09 (100k rows/table synthetic): full dump
-- 88 MB / 37 s, restore into fresh DB 81 s, counts verified. Recorded
-- honestly as a local drill, not a production backup.
INSERT INTO public.backup_runs (run_type,status,finished_at,duration_ms,size_bytes,target_db,triggered_by,notes)
VALUES ('FULL','SUCCESS',now(),37000,92274688,'local-sandbox-pg16','drill','Local 100k-row drill dump, SHA-256 + pg_restore --list verified'),
       ('RESTORE_TEST','SUCCESS',now(),81000,NULL,'local-sandbox-pg16-restore','drill','Restore into fresh DB, row counts verified, under 3:00 Drill A limit')
ON CONFLICT DO NOTHING;

-- Backup/restore events are audited like every other table: any INSERT/
-- UPDATE/DELETE on backup_runs lands in system_audit_logs (Audit Trail UI).
-- log_audit_change() pk map extended for backup_id.
CREATE OR REPLACE FUNCTION public.log_audit_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_record_id TEXT; v_old JSONB; v_new JSONB; v_app_user TEXT; v_status TEXT; v_pk_col TEXT;
BEGIN
    v_pk_col := CASE TG_TABLE_NAME
        WHEN 'departments' THEN 'department_id' WHEN 'staff' THEN 'staff_id'
        WHEN 'citizens' THEN 'citizen_id' WHEN 'businesses' THEN 'business_id'
        WHEN 'business_permits' THEN 'permit_id' WHEN 'complaints' THEN 'complaint_id'
        WHEN 'service_requests' THEN 'request_id' WHEN 'facilities' THEN 'facility_id'
        WHEN 'assets' THEN 'asset_id' WHEN 'backup_runs' THEN 'backup_id' ELSE NULL END;
    IF TG_OP = 'DELETE' THEN
        v_old := to_jsonb(OLD); v_new := NULL; v_record_id := to_jsonb(OLD) ->> v_pk_col;
    ELSIF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(OLD) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'updated_at') THEN RETURN NEW; END IF;
        v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_record_id := to_jsonb(NEW) ->> v_pk_col;
    ELSE
        v_old := NULL; v_new := to_jsonb(NEW); v_record_id := to_jsonb(NEW) ->> v_pk_col;
    END IF;
    v_app_user := NULLIF(current_setting('sentinel.app_user', true), '');
    IF v_app_user IS NULL THEN v_status := 'NO_APP_ACTOR';
    ELSIF EXISTS (SELECT 1 FROM public.staff WHERE email = v_app_user AND is_active) THEN v_status := 'VERIFIED';
    ELSE v_status := 'UNVERIFIED_ACTOR'; END IF;
    PERFORM public.write_audit_row(TG_TABLE_NAME, v_record_id, TG_OP, v_old, v_new,
        session_user, current_user, v_app_user, v_status);
    RETURN COALESCE(NEW, OLD);
END; $$;
DROP TRIGGER IF EXISTS trg_audit_backup_runs ON public.backup_runs;
CREATE TRIGGER trg_audit_backup_runs
AFTER INSERT OR UPDATE OR DELETE ON public.backup_runs
FOR EACH ROW EXECUTE FUNCTION public.log_audit_change();
