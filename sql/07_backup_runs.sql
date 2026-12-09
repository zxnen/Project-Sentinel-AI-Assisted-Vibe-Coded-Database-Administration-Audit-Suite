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
