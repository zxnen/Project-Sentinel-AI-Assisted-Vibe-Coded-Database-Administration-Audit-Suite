-- 06_hardening.sql — close the anon/PostgREST exposure found 2026-12-09.
-- Supabase defaults grant anon/authenticated full access to public tables;
-- with RLS disabled that meant anyone holding the public anon key could
-- read/write/truncate every table incl. app_users/app_sessions.
-- The app server connects directly as app_readwrite/audit_readonly/dba_admin,
-- so revoking anon/authenticated does not affect it. RLS policies below are
-- permissive for the three app roles only; per-table GRANTs still decide
-- what each role may actually do (e.g. audit_readonly has no raw audit SELECT).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_sessions','app_users','assets','business_permits','businesses','citizens','complaints','departments','facilities','service_requests','staff','system_audit_logs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS sentinel_app_roles ON public.%I', t);
    EXECUTE format('CREATE POLICY sentinel_app_roles ON public.%I FOR ALL TO app_readwrite, audit_readonly, dba_admin USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
DELETE FROM public.app_sessions WHERE expires_at <= now();
