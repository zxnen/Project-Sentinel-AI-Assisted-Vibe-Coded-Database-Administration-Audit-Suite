# Test report — `sql/03_triggers_audit.sql`

- **Date:** 2026-11-28
- **Environment:** PostgreSQL 16.15 (Ubuntu), local scratch database `sentinel_test`
- **Loaded, in order:** `sql/01_schema_rbac.sql`, then `03_triggers_audit.sql` (both with `ON_ERROR_STOP=1`, no errors)
- **File tested:** `03_triggers_audit.sql` in this folder (draft — not pushed to GitHub)

## Results

| # | Test | Result |
|---|------|--------|
| 1 | 9 audit triggers exist, one per operational table, each INSERT/UPDATE/DELETE | PASS |
| 2 | Department INSERT → UPDATE → DELETE produces 3 audit rows, correct old/new values (budget 100000 → 150000) | PASS |
| 3 | No-op UPDATE (same value) creates no audit row | PASS (after fix, see below) |
| 4 | Citizen with live permit cannot be deleted; guard error names the counts; citizen survives; no DELETE audit row for the failed delete | PASS |
| 5 | APPROVED permit number cannot be changed; number stays `BP-2026-000001` | PASS |
| 6 | `app_readwrite` cannot INSERT directly into `system_audit_logs` (permission denied), but its own department INSERT **is** audited, recorded as `app_readwrite` | PASS (after fix, see below) |
| 7 | `SET LOCAL sentinel.app_user = 'test.clerk'` records `application_user = test.clerk` | PASS |
| 8 | `audit_readonly` can SELECT the audit log (12 rows) but cannot INSERT into it | PASS |
| 9a | READ COMMITTED lost update: A sets fee 2000, B sets 2500, final fee 2500 — A's change silently lost; audit shows both updates (1500→2000, 2000→2500) | PASS (expected behaviour, documented in file) |
| 9b | REPEATABLE READ: same scenario, B fails with `could not serialize access due to concurrent update` (40001); final fee stays 2000; audit shows only A's update | PASS |

## Bugs the live test caught (and fixed in the file)

1. **Actor was always logged as `dba_admin`.** The audit function is `SECURITY DEFINER`, so `CURRENT_USER` inside it is always the function owner. Fixed: `database_user` now uses `session_user`, the authenticated login. Verified in test 6: an `app_readwrite` change is now recorded as `app_readwrite`.
2. **No-op UPDATEs were still logged.** The `updated_at` timestamp trigger in `01` bumps `updated_at` on every UPDATE, so a whole-row OLD vs NEW comparison always differed. Fixed: the comparison now excludes `updated_at`. Verified in test 3: audit count stayed at 4 after a same-value UPDATE.
3. **GUC name rejected.** `SET LOCAL app.current_user = ...` fails — `current_user` is a reserved keyword. Renamed to `sentinel.app_user`. Verified in test 7.

## v2 — Identity fix (2026-11-28, same day, after Ian's 8.5/10 review)

Ian's first fix request: the audit trail must reliably identify who is responsible. v1 logged every actor as `dba_admin` because the single SECURITY DEFINER function masked `current_user`. v2 splits the work into two layers:

- **Trigger `log_audit_change()` (SECURITY INVOKER)** captures identity as the operator: `login_user` (session_user, the authenticated login), `effective_role` (current_user at statement time), and the app claim from `sentinel.app_user`.
- **Writer `write_audit_row()` (SECURITY DEFINER, owned by dba_admin)** performs the INSERT, with three guards: it refuses direct calls (`pg_trigger_depth() = 0`), it rejects a `session_user` argument that differs from the real session, and it re-validates the app actor against active `staff` emails.
- New columns: `login_user`, `effective_role`, `identity_status` (`NO_APP_ACTOR` / `VERIFIED` / `UNVERIFIED_ACTOR`). `database_user` is kept for compatibility and always equals `login_user`.
- Column names are `login_user` / `effective_role`, not `session_user` / `current_user`: both of those are reserved keywords and v2 failed to load until they were renamed — the failed load was caught because the test run showed 0 audit rows.

### v2 test results (fresh DB, 01 + 03 v2, all live)

| # | Test | Result |
|---|------|--------|
| 1 | New columns exist | PASS |
| 2 | Direct postgres write: login=postgres, effective=postgres, NO_APP_ACTOR | PASS |
| 3 | `SET ROLE app_readwrite` as postgres: login=postgres, effective=app_readwrite — the two columns differ, as designed | PASS |
| 4 | `app_readwrite` login: login=app_readwrite, effective=app_readwrite | PASS |
| 5 | App actor = real active staff email (`maria.clerk@unisan.gov.ph`): recorded, VERIFIED | PASS |
| 6 | Spoof, unknown person (`mayor.fake@unisan.gov.ph`): application_user stored as NULL, UNVERIFIED_ACTOR | PASS |
| 7 | Spoof, real person (`juan.officer@unisan.gov.ph`) claimed from the shared app login: recorded VERIFIED, **but** login_user=app_readwrite sits beside it — the mismatch is visible in the trail | PASS, with documented residual risk (see below) |
| 8 | Direct call to `write_audit_row()` as postgres: `may only be called from an audit trigger`, 0 fake rows | PASS |
| 9 | Direct call to `write_audit_row()` as app_readwrite: same error, 0 fake rows | PASS |
| 10 | `app_readwrite` tries `SET ROLE dba_admin`: permission denied | PASS |
| 11 | Regression: no-op UPDATE creates no audit row (count stayed 16) | PASS |
| 12 | Regression: citizen delete guard + approved permit immutable, both with their own error messages | PASS |
| 13 | Concurrency re-run after v2: READ COMMITTED lost update (final fee 2500) and REPEATABLE READ 40001 failure (final fee 2000) both reproduced exactly | PASS |
| 14 | Concurrency is runnable, not just comments: `03_concurrency_test.py` in this folder runs both races against a live database (two real connections, psycopg2). Run as postgres OS user: `sudo -u postgres python3 03_concurrency_test.py [PERMIT_NUMBER]`. Observed 2026-11-28 on PostgreSQL 16.15, twice (v1 and after the v2 rewrite): identical results both times | PASS |

### Honest residual risk (documented in the file, not hidden)

With one shared app login (`app_readwrite`), the database cannot prove *which* app user a claim belongs to — test 7 proves it: anyone with SQL access as `app_readwrite` can claim to be Juan, and the staff check only proves Juan exists. What v2 does instead: the spoof can never stand alone (the unspoofable `login_user` is on the same row), unknown names are never preserved, and `identity_status` marks how much each row's app attribution can be trusted. The real fix is per-user database logins (or Supabase Auth JWTs); until Sentinel has that, `application_user` is evidence, not proof.

## Notes for the defense

- `app_readwrite` has SELECT/INSERT/UPDATE on operational tables but **no DELETE** (Phase 1 RBAC) — a DELETE attempted as that role correctly fails with permission denied.
- The audit log is append-only for everyone except `dba_admin`; the trigger writes through `SECURITY DEFINER`, not through a direct grant.
- Concurrency recommendation in the file stands: READ COMMITTED for day-to-day writes, REPEATABLE READ for money writes (`fee_amount`, `penalty_amount`), with the app catching error 40001 and retrying.
