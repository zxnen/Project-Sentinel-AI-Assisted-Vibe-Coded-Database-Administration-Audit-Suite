# Test report — `sql/04_views_masking.sql`

- **Date:** 2026-11-28
- **Environment:** PostgreSQL 16.15 (Ubuntu), local scratch database `sentinel_test04`
- **Loaded, in order:** `sql/01_schema_rbac.sql`, then `04_views_masking.sql` (both with `ON_ERROR_STOP=1`, no errors)
- **File tested:** `04_views_masking.sql` in this folder (draft — not pushed to GitHub)

## Results

| # | Test | Result |
|---|------|--------|
| 1 | File loads cleanly after 01; 6 views + 8 functions created | PASS |
| 2 | Citizen view: PhilSys `1234-5678901-2` → `XXX-XX-9012`, email → `j***@gmail.com`, phone `+639171234567` → `***-***-4567`, DOB → birth year 1990, street address not shown | PASS |
| 3 | Staff view: email → `m***@unisan.gov.ph`, phone → `***-***-4567`, employee no. → `EMP-****-0001`, salary 28000 hidden behind band `25K - 49K` | PASS |
| 4 | Department view: contact email/phone masked, budget kept | PASS |
| 5 | Business view: TIN `123-456-789-000` → `***-***-9000`, registration → `***-***-0001`, capital 250000 → band `100K - 999K` | PASS |
| 6 | Permit view (join): permit number/fees kept in full, citizen PII masked through the join | PASS |
| 7 | Audit view: old/new JSONB scrubbed (email, phone, PhilSys, street, DOB→year), application_user email masked, client IP `192.168.1.45` → network `192.168.1.0`, query_text dropped | PASS |
| 8 | Hashing: PhilSys SHA-256 hash stored on insert; `verify_citizen_philsys` true for correct value, false for wrong value; same for TIN via `verify_business_tin` | PASS |
| 9 | Hash stays in sync: changing PhilSys ID updates the hash, old value stops verifying | PASS |
| 10 | `app_readwrite` can SELECT the compliance views | PASS |
| 11 | `audit_readonly` can SELECT the compliance views and the audit view, but base `citizens` SELECT is denied (permission denied) | PASS |
| 12 | Re-running 04 a second time: exit 0, no data lost, views still return 1 row | PASS |
| 13 | Edge cases: NULL stays NULL, email without `@` → `***`, phone shorter than 4 digits → `***-***-****` | PASS |
| 14 | Leakage check: no plain PhilSys ID, email, phone, street address, full DOB or exact salary appears in the citizen/staff view output | PASS |

## Bug the live test caught (and fixed in the file)

1. **National ID mask took the last 4 characters, not the last 4 digits.** `1234-5678901-2` became `XXX-XX-01-2` because the trailing `-2` counted as characters. Fixed: `mask_national_id` now strips non-digits first, so the result is `XXX-XX-9012`, matching the guide's `XXX-XX-1234` format. Verified after the fix.

## Honest residual risk (documented in the file, not hidden)

`app_readwrite` still has base-table SELECT from Phase 1 (test 11 vs the app role check: `app_readwrite` SELECT on raw `citizens` succeeds). So these views protect the dashboard, reports, exports and `audit_readonly` — they do not, on their own, stop a login with direct SQL access from reading raw PII. Real enforcement would mean revoking base-table SELECT from `app_readwrite` and routing the app through the views, which breaks the Phase 1 app's direct reads and needs a separate write path. That is a follow-up decision, not hidden behind a view.

Also: PII is hashed for verification, masked in every reporting view, but **not yet encrypted at rest** — `philsys_id` and `tin_number` are still stored in plain text by 01. The honest answer if the instructor asks is: hashed + masked, not encrypted.

## Notes for the defense

- Masking is deterministic and format-preserving: email keeps first letter + domain, phone/ID keep only last 4 digits.
- Minimisation as well as masking: DOB → year, street → barangay + city only, salary/capital → bands, query_text dropped from the audit view.
- No view uses `SELECT *`, so a new PII column added to a base table cannot leak through a view by accident.
