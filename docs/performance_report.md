# Project Sentinel — Query Optimization Report

**Course:** COMP 018, Database Administration, PUP Unisan
**Instructor:** Ryan P. Villalon
**Phase 2, Session 3:** Query Optimization
**Deliverables:** `sql/05_performance.sql` and this report
(`docs/performance_report.pdf` is generated from this markdown source)

> **Status:** Measured live on 2026-12-09 (PostgreSQL 16.2, local
> sandbox) against the Section 0 synthetic 100k-row seed. Both queries
> exceeded the guide's > 50% cost-reduction target: Q1 cost fell 93.64%
> (5,352.58 → 340.40) and Q2 cost fell 97.74% (6,048.13 → 136.61).
> These are local-sandbox numbers on synthetic data, not Supabase
> production measurements.

---

## 1. Objective

The official COMP 018 guide requires, for Session 3:

- at least **2 unoptimized multi-table JOINs**,
- **`EXPLAIN ANALYZE` before and after** optimization,
- **composite / covering indexes** as the optimization, and
- a **> 50% cost reduction target**.

This report covers two operational queues that a municipal office would
actually run every day against the Phase 1 schema
(`sql/01_schema_rbac.sql`, 10 tables, 3NF):

| # | Query | Tables joined | Operational question |
|---|-------|---------------|----------------------|
| Q1 | Permit compliance queue | `business_permits` ⋈ `businesses` ⋈ `citizens` ⟕ `staff` | Which approved permits are unpaid and expiring within 90 days, soonest first, and who owns/approved them? |
| Q2 | Complaints operations queue | `complaints` ⋈ `citizens` ⋈ `departments` ⟕ `staff` | Which open, high-urgency complaints from the last 90 days are still waiting, oldest first, and who owns them? |

Both queries end in `ORDER BY <date>, <ticket/permit number> LIMIT 100`,
the shape of a real work queue page: the office reads the first page, not
the whole table. That shape is exactly what the indexes in Section 4 are
designed to serve.

## 2. Starting point: Phase 1 indexes

Phase 1 (`01_schema_rbac.sql`, section 13) already created single-purpose
indexes. The ones touching these two queries are:

| Phase 1 index | Definition | Why it is not enough here |
|---------------|------------|---------------------------|
| `idx_permits_status` | `business_permits(permit_status)` | Narrows by status only. It cannot apply the payment-status filter, the 90-day expiry window, or the expiry sort. |
| `idx_permits_business_id` | `business_permits(business_id)` | Serves "permits of one business", the reverse direction of Q1's join. |
| `idx_permits_citizen_id` | `business_permits(citizen_id)` | Serves "permits of one citizen", not the compliance queue. |
| `idx_businesses_citizen_id` | `businesses(citizen_id)` | Not used by Q1, which probes `businesses` by primary key. |
| `idx_complaints_dept_status` | `complaints(department_id, status)` | Q2 is cross-department and also filters on `priority` and `incident_date`, which this index cannot narrow. |
| `idx_complaints_citizen_id` | `complaints(citizen_id)` | Serves per-citizen complaint history, not the operations queue. |

Plus every `PRIMARY KEY` / `UNIQUE` index, which the joins use to probe
`businesses`, `citizens`, `staff`, and `departments` — but a PK probe
still fetches the heap page to read the displayed name columns.

So the baseline is not "no indexes"; it is "indexes that do not match
these filter + sort combinations". That is the honest unoptimized state
the guide asks us to measure first.

## 3. The two benchmark queries

Full runnable text is in `sql/05_performance.sql`, Sections 1 (BEFORE)
and 4 (AFTER). The two sections are byte-identical; only the indexes
created in between change.

### Q1 — Permit compliance queue

```sql
SELECT p.permit_number, p.permit_type, p.fee_amount, p.penalty_amount,
       p.payment_status, p.permit_status, p.expiry_date,
       b.business_name, b.barangay AS business_barangay,
       c.first_name AS owner_first_name, c.last_name AS owner_last_name,
       s.first_name AS approver_first_name, s.last_name AS approver_last_name
FROM public.business_permits p
JOIN public.businesses b ON b.business_id = p.business_id
JOIN public.citizens  c ON c.citizen_id  = p.citizen_id
LEFT JOIN public.staff s ON s.staff_id   = p.approved_by_staff_id
WHERE p.permit_status = 'APPROVED'
  AND p.payment_status IN ('PENDING', 'OVERDUE')
  AND p.expiry_date >= CURRENT_DATE
  AND p.expiry_date <  CURRENT_DATE + 90
ORDER BY p.expiry_date ASC, p.permit_number ASC
LIMIT 100;
```

Filter values come straight from the Phase 1 `CHECK` constraints:
`permit_status ∈ {SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED, EXPIRED}`,
`payment_status ∈ {PENDING, PAID, EXEMPT, OVERDUE}`. The `LEFT JOIN` to
`staff` is required because `approved_by_staff_id` is nullable.

### Q2 — Complaints operations queue

```sql
SELECT cp.complaint_ticket, cp.category, cp.priority, cp.status,
       cp.incident_date, cp.incident_location,
       c.first_name AS complainant_first_name, c.last_name AS complainant_last_name,
       d.department_code, d.department_name,
       s.first_name AS assignee_first_name, s.last_name AS assignee_last_name
FROM public.complaints cp
JOIN public.citizens    c ON c.citizen_id    = cp.citizen_id
JOIN public.departments d ON d.department_id = cp.department_id
LEFT JOIN public.staff  s ON s.staff_id      = cp.assigned_staff_id
WHERE cp.status IN ('FILED', 'INVESTIGATING')
  AND cp.priority IN ('HIGH', 'CRITICAL')
  AND cp.incident_date >= CURRENT_DATE - 90
  AND cp.incident_date <= CURRENT_DATE
ORDER BY cp.incident_date ASC, cp.complaint_ticket ASC
LIMIT 100;
```

Again the values are the schema's own vocabulary:
`status ∈ {FILED, INVESTIGATING, ACTION_TAKEN, RESOLVED, DISMISSED}`,
`priority ∈ {LOW, MEDIUM, HIGH, CRITICAL}`, and `assigned_staff_id` is
nullable (unassigned complaints must still appear in the queue), hence
the `LEFT JOIN`.

## 4. Index design

Six new indexes, all `CREATE INDEX IF NOT EXISTS` (idempotent), none of
them duplicating a Phase 1 single-column index.

### 4.1 Queue indexes (partial + composite + covering)

```sql
CREATE INDEX IF NOT EXISTS idx_permits_compliance_queue
    ON public.business_permits (expiry_date, permit_number)
    INCLUDE (business_id, citizen_id, approved_by_staff_id,
             permit_type, fee_amount, penalty_amount,
             payment_status, permit_status)
    WHERE permit_status = 'APPROVED'
      AND payment_status IN ('PENDING', 'OVERDUE')
      AND expiry_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_complaints_ops_queue
    ON public.complaints (incident_date, complaint_ticket)
    INCLUDE (citizen_id, department_id, assigned_staff_id,
             category, priority, status, incident_location)
    WHERE status IN ('FILED', 'INVESTIGATING')
      AND priority IN ('HIGH', 'CRITICAL');
```

Three design decisions, in order of importance:

1. **The sort/range column leads.** `(expiry_date, permit_number)` and
   `(incident_date, complaint_ticket)` match each query's date range and
   its `ORDER BY` exactly. The planner can walk the index in order and
   stop after `LIMIT 100` rows instead of collecting every match and
   running a separate Sort node. The ticket/permit number is the
   tie-breaker in both the index and the `ORDER BY`, so the order is
   total and stable.
2. **The queue predicate is the partial-index predicate.** Only rows that
   can ever appear in the queue are stored: approved-and-unpaid permits,
   open-and-urgent complaints. Paid permits and resolved complaints —
   the majority of a mature table — cost nothing in these indexes. The
   benchmark queries repeat the predicates verbatim, which is what lets
   the planner prove the partial index applies. (Trade-off, stated
   honestly: a query with different status values cannot use these
   indexes and falls back to the Phase 1 indexes, which is why those
   are kept.)
3. **`INCLUDE` makes them covering.** Every other column the query reads
   from the driving table — join keys and displayed fields — rides along
   in the index leaf, so the queue scan can be index-only and never
   touch the heap for those 100 rows.

`idx_permits_compliance_queue` supersedes `idx_permits_status` **for
this query**; `idx_complaints_ops_queue` supersedes
`idx_complaints_dept_status` **for this query**. Nothing is dropped:
the Phase 1 indexes still serve per-business, per-citizen, and
per-department lookups.

### 4.2 Covering lookup indexes for the joined tables

```sql
CREATE INDEX IF NOT EXISTS idx_businesses_id_covering
    ON public.businesses (business_id) INCLUDE (business_name, barangay);
CREATE INDEX IF NOT EXISTS idx_citizens_id_covering
    ON public.citizens (citizen_id) INCLUDE (first_name, last_name);
CREATE INDEX IF NOT EXISTS idx_staff_id_covering
    ON public.staff (staff_id) INCLUDE (first_name, last_name);
CREATE INDEX IF NOT EXISTS idx_departments_id_covering
    ON public.departments (department_id)
    INCLUDE (department_code, department_name);
```

The joins probe these tables by primary key. The PK index finds the row,
but PostgreSQL must then fetch the heap page for the name columns. These
indexes store exactly the displayed columns next to the key, turning
each probe into an index-only scan. They duplicate the PK *key* on
purpose; the PK remains the uniqueness constraint. The cost is extra
storage and write overhead on four mostly-read tables, which is the
right trade for queue pages read far more often than names change.

### 4.3 Statistics

`ANALYZE` runs on all six touched tables after index creation so the
planner costs the new indexes with current distributions. Index-only
scans additionally need an up-to-date visibility map, so after loading
the Drill B seed the runbook calls for `VACUUM ANALYZE` outside a
transaction block. Without it the planner may still pick the indexes
but report heap fetches until the visibility map is current.

## 5. Methodology

1. **Data.** The Section 0 Drill B seed in a local sandbox database,
   with row counts: citizens 100,000, businesses 100,000,
   business_permits 100,000, complaints 100,000 (plus 5 departments and
   50 staff). `VACUUM ANALYZE` was run before measuring.
   The optional seed in `05_performance.sql` Section 0 generates
   100,000 synthetic rows in each of those four tables (plus 5
   departments and 50 staff for the foreign keys), respecting every
   Phase 1 `CHECK` constraint and ticket/permit number format. It is
   guarded off (`IF false`) and must only run on a demo database.
2. **Baseline.** Run Section 1 (`EXPLAIN (ANALYZE, BUFFERS)` for Q1 and
   Q2) before any Phase 2 index exists. If re-running the demo, drop
   the six Phase 2 indexes first (statements are in the SQL header) so
   the "before" state is real.
3. **Optimize.** Run Section 2 (indexes) and Section 3 (`ANALYZE`);
   `VACUUM ANALYZE` first if the seed was just loaded.
4. **Re-measure.** Run Section 4 — byte-identical queries — and compare.
5. **Repeatability.** Run each `EXPLAIN` 3 times and record the median
   total cost and execution time, so one cold-cache run does not decide
   the result. Record buffer counts (`shared hit` / `shared read`) from
   the median run.
6. **Reduction formula.**
   `cost reduction % = (before_cost − after_cost) / before_cost × 100`,
   using the top node's total cost. Same formula for execution time.
   Guide target: **> 50%**.

Environment: PostgreSQL 16.2, local sandbox database, run date
2026-12-09. Phase 2 indexes were dropped for the "before" runs and
recreated for the "after" runs; queries were identical in both states,
and each figure below is the median of 3 `EXPLAIN (ANALYZE, BUFFERS)`
runs. Measured on synthetic data locally — not on Supabase production.

## 6. Results

All figures are medians of 3 runs from the 2026-12-09 live measurement.
Buffer counts are total buffers reported for the median run.

### Q1 — Permit compliance queue

| Metric | Before | After | Change |
|--------|--------|-------|--------|
| Total cost (top node) | 5,352.58 | 340.40 | **93.64% reduction** |
| Execution time (median of 3) | 15.086 ms | 0.686 ms | **95.45% reduction (~22× faster)** |
| Planning time (median) | 0.934 ms | 0.790 ms | — |
| Buffers (total) | 2,881 | 616 | — |
| Rows returned | 100 (of 2,711 matching before `LIMIT`) | 100 (of 2,711 matching) | identical |
| Heap fetches (index-only scans) | n/a | not separately recorded; `VACUUM ANALYZE` ran before measuring, and heap fetches can occur until the visibility map is current | — |
| Plan shape | Bitmap Heap Scan via Phase 1 `idx_permits_status` (55,000 index rows) + nested-loop PK probes for all 2,711 matches + top-N Sort | Index Only Scan on `idx_permits_compliance_queue` walking in expiry order, stops at `LIMIT 100`, no Sort node | — |

### Q2 — Complaints operations queue

| Metric | Before | After | Change |
|--------|--------|-------|--------|
| Total cost (top node) | 6,048.13 | 136.61 | **97.74% reduction** |
| Execution time (median of 3) | 32.454 ms | 0.439 ms | **98.65% reduction (~74× faster)** |
| Planning time (median) | 1.127 ms | 0.729 ms | — |
| Buffers (total) | 3,419 | 318 | — |
| Rows returned | 100 (of 3,000 matching before `LIMIT`) | 100 (of 3,000 matching) | identical |
| Heap fetches (index-only scans) | n/a | not separately recorded; `VACUUM ANALYZE` ran before measuring, and heap fetches can occur until the visibility map is current | — |
| Plan shape | `idx_complaints_dept_status` probes per department + nested-loop PK probes for all 3,000 matches + top-N Sort | Index Only Scan on `idx_complaints_ops_queue` in `incident_date` order, stops at `LIMIT 100`, no Sort node | — |

### Verdict against the guide target

- Q1 cost reduction: **93.64%** (5,352.58 → 340.40) — **meets** the
  > 50% target. Execution time fell 95.45% (15.086 ms → 0.686 ms, ~22×).
- Q2 cost reduction: **97.74%** (6,048.13 → 136.61) — **meets** the
  > 50% target. Execution time fell 98.65% (32.454 ms → 0.439 ms, ~74×).
- Index sizes after creation: `idx_permits_compliance_queue` 2,840 kB,
  `idx_complaints_ops_queue` 1,912 kB, `idx_businesses_id_covering`
  7,144 kB, `idx_citizens_id_covering` 5,768 kB,
  `idx_staff_id_covering` 16 kB, `idx_departments_id_covering` 16 kB —
  about 17.7 MB total.

## 7. Observed plan change (live run, 2026-12-09)

Before: Q1 used a Bitmap Heap Scan via the Phase 1 `idx_permits_status`
index (55,000 index rows), then nested-loop primary-key probes for all
2,711 matching permits, then a top-N Sort — the database did work for
every match even though only 100 rows are displayed. Q2 probed
`idx_complaints_dept_status` per department, nested-loop probed all
3,000 matching complaints, and likewise finished with a top-N Sort.
Costs were 5,352.58 (Q1) and 6,048.13 (Q2).

After: both plans became an Index Only Scan on the partial queue index
(`idx_permits_compliance_queue` / `idx_complaints_ops_queue`), walking
already in `ORDER BY` order and stopping at `LIMIT 100`, with no Sort
node. Costs fell to 340.40 (Q1, −93.64%) and 136.61 (Q2, −97.74%);
median execution times fell to 0.686 ms and 0.439 ms. This matches the
design intent in Section 4: work becomes proportional to the 100
displayed rows plus the index descent instead of to all matches.
`VACUUM ANALYZE` was run before measuring; index-only scans still
depend on a current visibility map, so heap fetches can occur after
bulk changes until `VACUUM` runs again.

## 8. Drill B connection

Session 4's Drill B is a live 100k-row bottleneck diagnosis and index
fix. This deliverable is built for it:

1. Enable the Section 0 seed on the demo database (100k rows per main
   table), `VACUUM ANALYZE`, and drop the six Phase 2 indexes.
2. Run Q1 or Q2 with `EXPLAIN (ANALYZE, BUFFERS)` — show the measured
   bottleneck (Q1: Bitmap Heap Scan on `idx_permits_status`, 55,000
   index rows, probes for all 2,711 matches, top-N Sort; Q2:
   per-department `idx_complaints_dept_status` probes for all 3,000
   matches plus Sort) and name the cause: no Phase 1 index matches the
   filter + sort shape.
3. Create the matching queue index live (Section 2), `ANALYZE`, re-run
   the identical query, and show the index-only scan and the new cost.

## 9. Limitations and honest trade-offs

- **Partial indexes are narrow by design.** They only serve queries
  whose predicates imply the index predicate. A compliance report for
  `PAID` permits or a queue including `ACTION_TAKEN` complaints falls
  back to Phase 1 indexes. That is acceptable because the daily queues
  are fixed shapes, and the fallback still exists.
- **Write overhead.** Six additional indexes slow `INSERT`/`UPDATE` on
  the touched tables and consume storage (about 17.7 MB measured for the six indexes).
  The queues are read-heavy; the trade is deliberate, not free.
- **Index-only scans depend on the visibility map.** Right after a bulk
  load, heap fetches can be non-zero until `VACUUM` runs. In the
  2026-12-09 run `VACUUM ANALYZE` ran before measuring; heap fetches
  were not separately recorded, and that is stated in Section 6
  instead of a number being invented.
- **`CURRENT_DATE` windows move.** Both queues are relative to today, so
  exact row counts drift daily. Before/after runs must happen in the
  same session/day to stay comparable.
- **Small tables may not show the win.** On a 1,000-row Phase 1 seed the
  planner may legitimately prefer a sequential scan either way. The
  > 50% target was judged at the seeded 100k scale actually measured
  here (100,000 rows in each of citizens, businesses, business_permits,
  and complaints), which is also the Drill B scenario. The seed is
  synthetic and the run was a local PostgreSQL 16.2 sandbox, so these
  figures demonstrate the plan change at scale; they are not Supabase
  production timings.

## 10. Conclusion

Two daily work queues — approved-but-unpaid permits expiring within
90 days, and open high-urgency complaints from the last 90 days — were
optimized with partial composite covering queue indexes plus covering
lookup indexes for the joined tables. Measured live on 2026-12-09
(PostgreSQL 16.2, local sandbox, synthetic 100k-row seed, median of 3
runs), Q1 cost fell 93.64% (5,352.58 → 340.40; 15.086 ms → 0.686 ms)
and Q2 cost fell 97.74% (6,048.13 → 136.61; 32.454 ms → 0.439 ms),
with identical rows returned before and after. Both exceed the guide's
> 50% cost-reduction target.

---

*Source files: `sql/05_performance.sql` (seed, before/after benchmarks,
indexes, verification queries) and this report. Schema and Phase 1
indexes: `sql/01_schema_rbac.sql`. Nothing in this report claims a
measured result that is not copied from a live `EXPLAIN` run.*
