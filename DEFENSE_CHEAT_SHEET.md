# Defense Cheat Sheet — Project Sentinel Phase 2 (12 min)

**Rule for every number:** quote the measured figures below — 03/04
live-tested 2026-11-28 (PostgreSQL 16.15, 14 checks each) and
re-verified on PostgreSQL 16.2 on 2026-12-09; performance and restore
measured 2026-12-09 in a local PostgreSQL 16.2 sandbox (synthetic
100k seed). Never estimate beyond these.

## Speaker script

**0:00–0:30 Open.** "Phase 2 adds four things to the Phase 1 schema and
RBAC: audit triggers with concurrency, compliance masking, query
optimization, and backup/PITR. Each was tested live, as the role it
constrains."

**0:30–2:00 Audit triggers (`sql/03`).** INSERT→UPDATE→DELETE a
department → 3 audit rows, old/new values (budget 100000→150000). Change
something as `app_readwrite` → row says `app_readwrite`. "9 triggers, one
per operational table. Identity is captured by the invoker trigger
`log_audit_change()`; the privileged writer `write_audit_row()` refuses
direct calls and re-validates the app actor. `identity_status` says how
much each row can be trusted." Optional guard: citizen with live permit
can't be deleted; APPROVED permit number can't change; no-op UPDATE logs
nothing. Concurrency line: "READ COMMITTED lost an update — fee 2000
overwritten by 2500. REPEATABLE READ failed the second writer with 40001
and kept 2000. So: READ COMMITTED daily, REPEATABLE READ for money
writes, retry on 40001." (Runnable: `tests/03_concurrency_test.py`.)

**2:00–3:30 Masking (`sql/04`).** SELECT citizen view: PhilSys
`1234-5678901-2` → `XXX-XX-9012`, email → `j***@gmail.com`, phone →
`***-***-4567`, DOB → year 1990, no street. "6 views, no `SELECT *`,
salary/capital as bands, audit JSONB scrubbed, IP cut to network,
`query_text` dropped. PhilSys/TIN are SHA-256 hashed with verify
functions. 14 checks passed, including a leakage check and re-running
the file safely."

**3:30–5:00 Performance + backup.** "Two queues, 100k rows each table,
median of 3: permit queue cost 5,352.58 → 340.40, **−93.64%**, 15.086 ms
→ 0.686 ms; complaints queue cost 6,048.13 → 136.61, **−97.74%**,
32.454 ms → 0.439 ms. Partial composite covering indexes walk in
`ORDER BY` order and stop at `LIMIT 100` — no Sort node. Guide target
was > 50%; both beat it." Then backup: "88 MB dump in 37 s, SHA-256
checksum, restored into a fresh database in **81 seconds**, counts
matched source. Recovery is a rehearsed procedure, not a hope. Logical
path RPO is as of dump time; PITR/WAL is documented, not exercised in
that drill — we say so." 

**5:00–8:00 AI Audit (Zero-Blind-Trust).** ① Defect 02: "AI logged every
actor as `dba_admin` — `CURRENT_USER` inside `SECURITY DEFINER` is the
owner. Caught only by testing as `app_readwrite`. Fix: split identity
capture from the privileged write." ② Defect 04: "Masked views existed,
but `app_readwrite` could still SELECT raw `citizens`. A safe path
doesn't close the unsafe one — documented, not hidden." ③ Defect 03:
"Mask took last 4 characters: `XXX-XX-01-2`. Now digits only:
`XXX-XX-9012`." Close: "Every AI output ran live, with spoof and leakage
tests; unclosed limits are written in `AI_AUDIT.md`." (Backup example:
Defect 01, Phase 1 `GRANT ALL` + cascade delete.)

**8:00–12:00 Drill.** *A (restore):* follow `backups/restore_test.md`
exactly; narrate lost → backup chosen → verify counts/audit after.
*B (100k):* `EXPLAIN ANALYZE` → name the wide index scan + Sort/high
cost → add
composite/covering index → re-run, show new plan. Plan, index, re-measure.

## Likely Q&A — short answers

- **Is PII encrypted?** "Hashed (SHA-256, with verify functions) and
  masked in every view — not encrypted at rest yet; `philsys_id`/`tin_number`
  are still plain text in 01. It's in the audit."
- **Can the app role bypass masking?** "Yes, via Phase 1 base-table
  SELECT — views protect dashboard/reports/exports and `audit_readonly`
  (denied raw `citizens`, verified). Fix: revoke base SELECT, route app
  through views, separate write path. Open item, Defect 04."
- **Can someone fake the audit actor?** "Unknown names: stored NULL +
  `UNVERIFIED_ACTOR` (tested with `mayor.fake@unisan.gov.ph`). Claiming a
  real staff email from the shared login records VERIFIED, but
  `login_user=app_readwrite` sits beside it — evidence, not proof. Real
  fix: per-user logins/JWTs."
- **Can users write fake audit rows?** "No — `app_readwrite` can't INSERT
  into `system_audit_logs`, and direct `write_audit_row()` calls are
  refused; 0 fake rows in tests, both roles."
- **Why two functions for auditing?** "Identity must be read in the
  caller's context (invoker); the insert needs privilege the caller
  shouldn't hold (definer). One function can't do both safely — that was
  Defect 02."
- **Why not REPEATABLE READ everywhere?** "It aborts writers with 40001;
  fine for money, friction for daily writes. READ COMMITTED default,
  REPEATABLE READ + retry where a lost update costs money."
- **What does the audit log capture?** "Table, action, old/new values,
  `login_user`, `effective_role`, app actor + `identity_status`,
  timestamp. No-op updates excluded (comparison ignores `updated_at`)."
- **Masking format?** "Deterministic, format-preserving: email first
  letter + domain, phone/ID last 4 digits, DOB→year, salary/capital→bands.
  NULL stays NULL; malformed email → `***` (edge cases tested)."
- **How was this tested?** "Live on PostgreSQL 16.15, files loaded in
  order with `ON_ERROR_STOP=1`: 14 checks for 03 (v2), 14 for 04, all
  PASS — reports in `docs/`. Concurrency ran twice, identical results."
- **Performance improvement %?** "Q1 cost −93.64% (5,352.58 → 340.40),
  Q2 cost −97.74% (6,048.13 → 136.61); median of 3, PostgreSQL 16.2
  local sandbox, synthetic 100k seed — not Supabase production."
- **Restore time / RPO?** "Logical dump restored in 81 s, under the
  3-minute Drill A target, counts matched. RPO is as of dump time;
  PITR/WAL would tighten it but wasn't exercised in that drill." 
- **Biggest AI lesson?** "Reading AI code isn't testing it. Defects 02–04
  all looked correct; each fell only when run live as the constrained
  role, with spoof/leakage tests."
