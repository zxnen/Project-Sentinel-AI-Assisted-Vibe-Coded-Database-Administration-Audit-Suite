# Project Sentinel — Flaw Register (2026-12-09 full sweep)

Status key: FIXED-LIVE / FIXED-CODE / OPEN-NEEDS-SOURCE / DOCUMENTED

## Critical
1. **anon/authenticated full privileges + RLS disabled on all 12 tables** (incl. app_users/app_sessions). Anyone with the public anon key could read/write/truncate via PostgREST. FIX: revoke all from anon/authenticated, enable RLS, permissive policy only for app_readwrite/audit_readonly/dba_admin (grants still gate per-table access). See sql/06_hardening.sql.
2. **SQL Runner trusts client-supplied role** (repo server/src/index.ts:182, default dba_admin; frontend sends role from dropdown). Deployed version has auth — must verify server derives role from session and ignores body role. OPEN-NEEDS-SOURCE.
3. **"Dangerous SQL" regex is dead code** (computed, never used); read-only regex bypassable (CTE/comment/multi-statement). Fix at DB layer: read-only transaction + statement_timeout + single-statement enforcement. OPEN-NEEDS-SOURCE.
4. **Repo code has no auth at all**; deployed code (login/UserManagement) is NOT in GitHub — source drift. Repo != production is itself a flaw: commit deployed source. OPEN-NEEDS-SOURCE (requested from Ian).
5. ~~sysdev not in app_users~~ CORRECTED 2026-12-09: sysdev IS in app_users (9 rows matching UI exactly); earlier 7-row reading was erroneous. No hardcoded-credential evidence.

## High
6. **Data Viewer search does nothing** — server parses `search` (index.ts:152) and never uses it. Fix: ILIKE across allowlisted text columns in count+data queries, ORDER BY PK, escape wildcards. OPEN-NEEDS-SOURCE (exact patch in this register's appendix).
7. **Auth token in localStorage** (deployed) — XSS-readable. Fix: httpOnly Secure SameSite cookie or short-lived in-memory token + CSP.
8. **RBAC verifier (repo version) runs real INSERT/DROP attempts** unauthenticated, no rollback. Deployed version uses has_table_privilege — correct; ensure repo updated to match.
9. **Telemetry/schema/audit endpoints disclose internals** (query text, client IPs, column defaults) — admin-only + redaction in deployed version to verify.
10. **Expired sessions never cleaned** (8 of 9 expired). FIXED-LIVE: deleted; add periodic cleanup / delete-on-login in code. Leftover test accounts (test_audit active + 3 test_staff disabled) FIXED-LIVE 2026-12-09: all 4 disabled in app_users (UI disable toggle silently failed — confirm() issue, itself a flaw).
11. **dba_admin has CREATEROLE + CREATEDB + BYPASSRLS** — excessive. BYPASSRLS needed for raw reads under RLS; CREATEROLE/CREATEDB should be revoked unless demo needs them. DOCUMENTED (not revoked pre-defense to avoid breaking a live demo step).

## Medium
12. Loading flashes: 0 rows / OFFLINE / "No audit records" shown before data arrives (loading init false, empty-state checked before loading).
13. Core-records total mismatch (9,615 vs 9,597): sum includes app_users+app_sessions estimates; grid shows 10 core tables; reltuples is an estimate.
14. Ping single-sample, always green, HEALTHY at 1,036 ms. Smooth + thresholds + DEGRADED state.
15. Phase 1 banner/copy in Phase 2 system; RBAC explanations hardcoded by index (wrong for tests 4-5).
16. Audit Trail capped at 50, client-only filter; older events unfindable.
17. Error leakage: err.message/code/detail returned to client (13 places); health returns full version string.
18. No rate limiting / statement_timeout / body limit; 3 pools x 10 = 30 connections on Nano instance.
19. TLS rejectUnauthorized:false; hardcoded Supabase project ref in db.ts.
20. Pagination unvalidated (negative limit -> 500); no ORDER BY -> unstable pages.
21. Silent frontend failures: missing res.ok checks, stale data shown as current, RBAC view can crash on error JSON.
22. ~~Staff all ADMIN~~ CORRECTED: CLERK 500 / INSPECTOR 300 / OFFICER 180 / ADMIN 20; first page sorted ADMIN first. Not a flaw.
23. Active Sessions shows <insufficient privilege> for 9/11 rows (pg_stat_activity visibility) — label as privilege-masked or query via dba pool.
24. No performance/index page in UI despite Phase 2 Function 2 — evidence lives in docs/PPT only.

## Low
25. Accessibility: unlabeled controls, icon buttons w/o aria-label, color-only status, 10-11px low-contrast text.
26. Fixed sidebar, no mobile collapse; tab state not in URL; no error boundary.
27. Hardcoded 500MB/10 tables/thresholds/localhost fallback; duplicated table lists; any types; no lint/test scripts.
28. Audit log action_type hardcoded 'DDL' for SQL runner; insert failures swallowed (.catch(()=>{})); query_text stored verbatim (possible PII/secrets).
29. CORS credentials:true with env origin unvalidated.
30. No pool error handlers / graceful shutdown.

## Already fixed earlier today
- RBAC Test 3: audit_readonly raw audit-log SELECT revoked, masked view granted; verifier 5/5 PASSED.
- 04 pgcrypto extensions search_path; Phase 2 SQL 03-05 applied live (6 views, 27 triggers, 6 indexes, 1000 hashes).
