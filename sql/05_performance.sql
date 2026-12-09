-- ==============================================================================
-- PROJECT SENTINEL: 05_performance.sql
-- Course: COMP 018 - Database Administration | PUP Unisan Campus
-- Instructor: Ryan P. Villalon
-- Phase 2, Session 3: Query Optimization
--
-- PURPOSE
--   Benchmark two realistic, unoptimized multi-table JOINs against the real
--   Phase 1 schema (sql/01_schema_rbac.sql), then add composite / covering /
--   partial indexes designed for those exact filters, joins, and sorts, and
--   re-run the identical queries with EXPLAIN (ANALYZE, BUFFERS).
--
--   Query 1: Permit compliance queue
--            business_permits JOIN businesses JOIN citizens
--            LEFT JOIN staff (approver)
--            Approved permits with PENDING/OVERDUE payment expiring in the
--            next 90 days, soonest expiry first.
--
--   Query 2: Complaints operations queue
--            complaints JOIN citizens JOIN departments
--            LEFT JOIN staff (assignee)
--            Open (FILED/INVESTIGATING), HIGH/CRITICAL complaints from the
--            last 90 days, oldest incident first.
--
-- HOW TO RUN (demo / defense database only)
--   1. Prerequisite: Phase 1 schema (01_schema_rbac.sql) already applied.
--      Run as postgres or dba_admin (index creation needs table ownership).
--   2. OPTIONAL Drill B data: Section 0 seeds 100,000 synthetic rows each
--      into citizens, businesses, business_permits, and complaints (plus
--      5 departments and 50 staff to satisfy foreign keys). It is GUARDED
--      OFF by default (IF false). To use it, change `IF false` to `IF true`
--      in Section 0 and run that section FIRST, then run, outside any
--      transaction block:
--          VACUUM ANALYZE public.citizens, public.businesses,
--              public.business_permits, public.complaints,
--              public.departments, public.staff;
--      VACUUM matters: index-only scans need an up-to-date visibility map.
--      NEVER enable the seed on a production database.
--   3. Run Section 1 (BEFORE), save both EXPLAIN outputs.
--   4. Run Section 2 (indexes) and Section 3 (ANALYZE).
--   5. Run Section 4 (AFTER) and save both EXPLAIN outputs.
--      Sections 1 and 4 contain byte-identical queries; only the indexes
--      in between change, so the comparison is honest.
--   6. For a repeatable measurement, run each EXPLAIN 3 times and record
--      the median total cost / execution time in
--      docs/performance_report.md. Guide target: > 50% cost reduction.
--
-- RE-RUNNING THE DEMO
--   CREATE INDEX IF NOT EXISTS makes Section 2 idempotent, but that also
--   means a second full run has no true "before" state. To reset for a
--   live Drill B demonstration, first drop only the Phase 2 indexes:
--
--   -- DROP INDEX IF EXISTS public.idx_permits_compliance_queue;
--   -- DROP INDEX IF EXISTS public.idx_complaints_ops_queue;
--   -- DROP INDEX IF EXISTS public.idx_businesses_id_covering;
--   -- DROP INDEX IF EXISTS public.idx_citizens_id_covering;
--   -- DROP INDEX IF EXISTS public.idx_staff_id_covering;
--   -- DROP INDEX IF EXISTS public.idx_departments_id_covering;
--
-- PHASE 1 INDEXES ALREADY PRESENT (01_schema_rbac.sql, section 13)
--   idx_permits_business_id, idx_permits_citizen_id, idx_permits_status,
--   idx_businesses_citizen_id, idx_complaints_citizen_id,
--   idx_complaints_dept_status, plus every PRIMARY KEY / UNIQUE index.
--   Section 2 deliberately does NOT recreate those single-column indexes.
--   Notes beside each new index state which Phase 1 index it supersedes
--   for these two queues (supersede = the planner should prefer the new
--   index for this query shape; nothing is dropped, because the Phase 1
--   indexes still serve other query shapes, e.g. "all permits of one
--   business" or "complaints of one department by status").
-- ==============================================================================


-- ==============================================================================
-- SECTION 0 (OPTIONAL, GUARDED OFF): 100k-row synthetic seed for Drill B
-- ==============================================================================
-- Deterministic UUIDs (md5 of a label) make foreign keys easy to wire and
-- make the seed idempotent: ON CONFLICT DO NOTHING lets it be re-run
-- without duplicates or unique-constraint errors. Every generated value
-- respects the Phase 1 CHECK constraints (status/priority/category/type
-- vocabularies, ticket/permit number formats, email and phone patterns,
-- date_of_birth <= CURRENT_DATE, expiry_date >= issued_date, amounts >= 0).
--
-- Distributions are chosen so both benchmark queues are selective but
-- non-trivial at 100k rows:
--   Permits:    ~55% APPROVED, ~40% PENDING/OVERDUE payment, expiry spread
--               over CURRENT_DATE-365 .. CURRENT_DATE+364, so the 90-day
--               compliance window matches roughly 2-3k rows before LIMIT.
--   Complaints: ~60% open (FILED/INVESTIGATING), ~25% HIGH/CRITICAL,
--               incident dates over the last 365 days, so the 90-day
--               operations window matches roughly 3-4k rows before LIMIT.
-- (These are design estimates from the modulo distributions below, not
-- measured results; record real row counts from the EXPLAIN output.)
-- ==============================================================================

DO $seed$
BEGIN
    IF false THEN  -- <<<< change to `IF true` ONLY on a demo database

        -- Departments (FK target for staff and complaints) -----------------
        INSERT INTO public.departments (
            department_id, department_code, department_name, location,
            budget, contact_email, contact_phone
        )
        SELECT
            md5('sentinel-drill-department-' || g)::uuid,
            (ARRAY['MENRO', 'BPLO', 'MHO', 'MEO', 'MSWDO'])[g],
            (ARRAY['Environment and Natural Resources Office',
                   'Business Permits and Licensing Office',
                   'Municipal Health Office',
                   'Municipal Engineering Office',
                   'Social Welfare and Development Office'])[g],
            'Municipal Hall, Unisan, Quezon',
            1000000.00,
            lower((ARRAY['menro', 'bplo', 'mho', 'meo', 'mswdo'])[g])
                || '@unisan.example.ph',
            '042-000-000' || g
        FROM generate_series(1, 5) AS g
        ON CONFLICT DO NOTHING;

        -- Staff: 50 officers across the 5 departments ---------------------
        INSERT INTO public.staff (
            staff_id, department_id, employee_number, first_name, last_name,
            email, phone, job_title, role_level, salary, is_active
        )
        SELECT
            md5('sentinel-drill-staff-' || g)::uuid,
            md5('sentinel-drill-department-' || (((g - 1) % 5) + 1))::uuid,
            'EMP-DRILL-' || lpad(g::text, 4, '0'),
            'Staff' || g,
            'Drill',
            'staff.drill.' || g || '@unisan.example.ph',
            '09' || lpad(g::text, 9, '0'),
            'Municipal Officer',
            (ARRAY['ADMIN', 'OFFICER', 'CLERK', 'INSPECTOR'])[((g - 1) % 4) + 1],
            25000.00 + (g % 20) * 1000.00,
            TRUE
        FROM generate_series(1, 50) AS g
        ON CONFLICT DO NOTHING;

        -- Citizens: 100,000 ------------------------------------------------
        INSERT INTO public.citizens (
            citizen_id, philsys_id, first_name, middle_name, last_name,
            date_of_birth, gender, civil_status, address_street, barangay,
            city_municipality, province, contact_number, email,
            is_registered_voter
        )
        SELECT
            md5('sentinel-drill-citizen-' || g)::uuid,
            'PS-DRILL-' || lpad(g::text, 8, '0'),
            'Citizen' || g,
            NULL,
            'Drill' || (g % 5000),
            DATE '1960-01-01' + (g % 20000),          -- always <= CURRENT_DATE
            (ARRAY['MALE', 'FEMALE', 'OTHER'])[((g - 1) % 3) + 1],
            (ARRAY['SINGLE', 'MARRIED', 'WIDOWED', 'SEPARATED'])[((g - 1) % 4) + 1],
            g || ' Drill Street',
            'Barangay ' || (((g - 1) % 25) + 1),
            'Unisan',
            'Quezon',
            '09' || lpad(g::text, 9, '0'),            -- matches ^09[0-9]{9}$
            'citizen.drill.' || g || '@example.ph',
            (g % 5) <> 0
        FROM generate_series(1, 100000) AS g
        ON CONFLICT DO NOTHING;

        -- Businesses: 100,000, one per seeded citizen ----------------------
        INSERT INTO public.businesses (
            business_id, citizen_id, business_name, trade_name,
            registration_number, tin_number, business_type, address_street,
            barangay, capital_investment
        )
        SELECT
            md5('sentinel-drill-business-' || g)::uuid,
            md5('sentinel-drill-citizen-' || g)::uuid,
            'Drill Business ' || g,
            'Drill Trade ' || g,
            'REG-DRILL-' || lpad(g::text, 8, '0'),
            'TIN-DRILL-' || lpad(g::text, 8, '0'),
            (ARRAY['SOLE_PROPRIETORSHIP', 'PARTNERSHIP',
                   'CORPORATION', 'COOPERATIVE'])[((g - 1) % 4) + 1],
            g || ' Drill Street',
            'Barangay ' || (((g - 1) % 25) + 1),
            10000.00 + (g % 1000) * 100.00
        FROM generate_series(1, 100000) AS g
        ON CONFLICT DO NOTHING;

        -- Business permits: 100,000 ---------------------------------------
        INSERT INTO public.business_permits (
            permit_id, business_id, citizen_id, permit_number, permit_type,
            fee_amount, penalty_amount, payment_status, permit_status,
            issued_date, expiry_date, approved_by_staff_id
        )
        SELECT
            md5('sentinel-drill-permit-' || s.g)::uuid,
            md5('sentinel-drill-business-' || s.g)::uuid,
            md5('sentinel-drill-citizen-' || s.g)::uuid,
            'BP-2026-' || lpad(s.g::text, 6, '0'),     -- matches ^BP-[0-9]{4}-[0-9]{6}$
            (ARRAY['NEW', 'RENEWAL', 'SPECIAL'])[((s.g - 1) % 3) + 1],
            500.00 + (s.g % 5000),
            CASE WHEN s.payment_status IN ('PENDING', 'OVERDUE')
                 THEN (s.g % 500)::numeric ELSE 0.00 END,
            s.payment_status,
            s.permit_status,
            s.expiry_date - 365,                       -- expiry >= issued
            s.expiry_date,
            CASE WHEN s.permit_status = 'APPROVED'
                 THEN md5('sentinel-drill-staff-' || (((s.g - 1) % 50) + 1))::uuid
                 ELSE NULL END
        FROM (
            SELECT
                g,
                CASE
                    WHEN g % 100 < 55 THEN 'APPROVED'
                    WHEN g % 100 < 70 THEN 'SUBMITTED'
                    WHEN g % 100 < 80 THEN 'UNDER_REVIEW'
                    WHEN g % 100 < 90 THEN 'EXPIRED'
                    ELSE 'REJECTED'
                END AS permit_status,
                CASE
                    WHEN (g * 37) % 100 < 50 THEN 'PAID'
                    WHEN (g * 37) % 100 < 75 THEN 'PENDING'
                    WHEN (g * 37) % 100 < 90 THEN 'OVERDUE'
                    ELSE 'EXEMPT'
                END AS payment_status,
                CURRENT_DATE + ((g % 730) - 365) AS expiry_date
            FROM generate_series(1, 100000) AS g
        ) AS s
        ON CONFLICT DO NOTHING;

        -- Complaints: 100,000 ---------------------------------------------
        INSERT INTO public.complaints (
            complaint_id, complaint_ticket, citizen_id, department_id,
            assigned_staff_id, incident_date, incident_location, category,
            description, priority, status, resolution_notes, resolved_at
        )
        SELECT
            md5('sentinel-drill-complaint-' || s.g)::uuid,
            'CMP-2026-' || lpad(s.g::text, 6, '0'),    -- matches ^CMP-[0-9]{4}-[0-9]{6}$
            md5('sentinel-drill-citizen-' || s.g)::uuid,
            md5('sentinel-drill-department-' || (((s.g - 1) % 5) + 1))::uuid,
            CASE WHEN s.g % 10 = 0 THEN NULL           -- 10% unassigned
                 ELSE md5('sentinel-drill-staff-' || (((s.g - 1) % 50) + 1))::uuid
            END,
            CURRENT_DATE - (s.g % 365),
            'Drill location ' || (s.g % 1000) || ', Unisan, Quezon',
            (ARRAY['SANITATION', 'NOISE', 'TRAFFIC', 'PUBLIC_SAFETY',
                   'ADMINISTRATIVE', 'ENVIRONMENTAL', 'OTHER'])[((s.g - 1) % 7) + 1],
            'Synthetic Drill B complaint ' || s.g,
            s.priority,
            s.status,
            CASE WHEN s.status = 'RESOLVED' THEN 'Resolved (synthetic)' END,
            CASE WHEN s.status = 'RESOLVED'
                 THEN CURRENT_TIMESTAMP - ((s.g % 30) || ' days')::interval END
        FROM (
            SELECT
                g,
                CASE
                    WHEN g % 100 < 35 THEN 'FILED'
                    WHEN g % 100 < 60 THEN 'INVESTIGATING'
                    WHEN g % 100 < 75 THEN 'ACTION_TAKEN'
                    WHEN g % 100 < 95 THEN 'RESOLVED'
                    ELSE 'DISMISSED'
                END AS status,
                CASE
                    WHEN (g * 53) % 100 < 40 THEN 'LOW'
                    WHEN (g * 53) % 100 < 75 THEN 'MEDIUM'
                    WHEN (g * 53) % 100 < 93 THEN 'HIGH'
                    ELSE 'CRITICAL'
                END AS priority
            FROM generate_series(1, 100000) AS g
        ) AS s
        ON CONFLICT DO NOTHING;

        RAISE NOTICE 'Drill B seed inserted (or already present). '
                     'Run VACUUM ANALYZE on the six tables next.';
    ELSE
        RAISE NOTICE 'Section 0 seed is guarded OFF (IF false). '
                     'Enable it only on a demo database for Drill B.';
    END IF;
END
$seed$;


-- ==============================================================================
-- SECTION 1: BEFORE -- baseline EXPLAIN (ANALYZE, BUFFERS)
-- ==============================================================================
-- Run these two statements BEFORE Section 2 and save the full output.
-- Expected baseline shape (verify live, do not assume): the Phase 1
-- single-column idx_permits_status / idx_complaints_dept_status cannot
-- serve the payment/priority + date-range + sort combination, so the
-- planner typically falls back to a sequential scan or a wide index scan
-- plus an explicit Sort node, then heap lookups for every joined row.
-- ==============================================================================

-- Query 1 (BEFORE): Permit compliance queue -----------------------------------
EXPLAIN (ANALYZE, BUFFERS)
SELECT
    p.permit_number,
    p.permit_type,
    p.fee_amount,
    p.penalty_amount,
    p.payment_status,
    p.permit_status,
    p.expiry_date,
    b.business_name,
    b.barangay AS business_barangay,
    c.first_name AS owner_first_name,
    c.last_name  AS owner_last_name,
    s.first_name AS approver_first_name,
    s.last_name  AS approver_last_name
FROM public.business_permits p
JOIN public.businesses b
    ON b.business_id = p.business_id
JOIN public.citizens c
    ON c.citizen_id = p.citizen_id
LEFT JOIN public.staff s
    ON s.staff_id = p.approved_by_staff_id
WHERE p.permit_status = 'APPROVED'
  AND p.payment_status IN ('PENDING', 'OVERDUE')
  AND p.expiry_date >= CURRENT_DATE
  AND p.expiry_date <  CURRENT_DATE + 90
ORDER BY p.expiry_date ASC, p.permit_number ASC
LIMIT 100;

-- Query 2 (BEFORE): Complaints operations queue -------------------------------
EXPLAIN (ANALYZE, BUFFERS)
SELECT
    cp.complaint_ticket,
    cp.category,
    cp.priority,
    cp.status,
    cp.incident_date,
    cp.incident_location,
    c.first_name AS complainant_first_name,
    c.last_name  AS complainant_last_name,
    d.department_code,
    d.department_name,
    s.first_name AS assignee_first_name,
    s.last_name  AS assignee_last_name
FROM public.complaints cp
JOIN public.citizens c
    ON c.citizen_id = cp.citizen_id
JOIN public.departments d
    ON d.department_id = cp.department_id
LEFT JOIN public.staff s
    ON s.staff_id = cp.assigned_staff_id
WHERE cp.status IN ('FILED', 'INVESTIGATING')
  AND cp.priority IN ('HIGH', 'CRITICAL')
  AND cp.incident_date >= CURRENT_DATE - 90
  AND cp.incident_date <= CURRENT_DATE
ORDER BY cp.incident_date ASC, cp.complaint_ticket ASC
LIMIT 100;


-- ==============================================================================
-- SECTION 2: Composite / covering / partial indexes
-- ==============================================================================
-- Design rules applied:
--   * The sort/range column leads each queue index, so the planner can
--     walk the index in ORDER BY order and stop at LIMIT 100 instead of
--     scanning every match and sorting.
--   * The exact queue predicates live in the partial-index WHERE clause.
--     Rows that can never appear in the queue (e.g. PAID permits, RESOLVED
--     complaints) are not stored in the index at all, keeping it small.
--     The benchmark queries repeat those predicates verbatim, which is
--     what allows the planner to prove the partial index applies.
--   * INCLUDE columns carry every other column the query reads from that
--     table (join keys + displayed fields), enabling index-only scans
--     once the visibility map is current (VACUUM ANALYZE).
--   * No Phase 1 single-column index is duplicated.
-- ==============================================================================

-- Query 1 queue index ----------------------------------------------------------
-- Serves: expiry range + ORDER BY expiry_date, permit_number + LIMIT,
--         filtered to APPROVED and unpaid (PENDING/OVERDUE) permits.
-- Supersedes for this query: idx_permits_status (permit_status alone
--         cannot narrow by payment status, expiry window, or sort order).
-- Does not replace: idx_permits_business_id / idx_permits_citizen_id,
--         which still serve per-business / per-citizen permit lookups.
CREATE INDEX IF NOT EXISTS idx_permits_compliance_queue
    ON public.business_permits (expiry_date, permit_number)
    INCLUDE (business_id, citizen_id, approved_by_staff_id,
             permit_type, fee_amount, penalty_amount,
             payment_status, permit_status)
    WHERE permit_status = 'APPROVED'
      AND payment_status IN ('PENDING', 'OVERDUE')
      AND expiry_date IS NOT NULL;

-- Query 2 queue index ----------------------------------------------------------
-- Serves: incident_date range + ORDER BY incident_date, complaint_ticket
--         + LIMIT, filtered to open, high-urgency complaints.
-- Supersedes for this query: idx_complaints_dept_status (department_id,
--         status) -- this queue is cross-department and also filters on
--         priority and incident_date, which that index cannot narrow.
-- Does not replace: idx_complaints_citizen_id (per-citizen history) or
--         idx_complaints_dept_status (per-department queues).
CREATE INDEX IF NOT EXISTS idx_complaints_ops_queue
    ON public.complaints (incident_date, complaint_ticket)
    INCLUDE (citizen_id, department_id, assigned_staff_id,
             category, priority, status, incident_location)
    WHERE status IN ('FILED', 'INVESTIGATING')
      AND priority IN ('HIGH', 'CRITICAL');

-- Covering lookup indexes for the joined tables --------------------------------
-- The joins probe businesses / citizens / staff / departments by primary
-- key. The PK indexes already find the row, but then PostgreSQL must fetch
-- the heap page to read the displayed name columns. These covering indexes
-- store exactly the columns both queues display, so the probe can be an
-- index-only scan. They duplicate the PK *key* on purpose; the PK itself
-- remains the uniqueness constraint and is not dropped.
CREATE INDEX IF NOT EXISTS idx_businesses_id_covering
    ON public.businesses (business_id)
    INCLUDE (business_name, barangay);

CREATE INDEX IF NOT EXISTS idx_citizens_id_covering
    ON public.citizens (citizen_id)
    INCLUDE (first_name, last_name);

CREATE INDEX IF NOT EXISTS idx_staff_id_covering
    ON public.staff (staff_id)
    INCLUDE (first_name, last_name);

CREATE INDEX IF NOT EXISTS idx_departments_id_covering
    ON public.departments (department_id)
    INCLUDE (department_code, department_name);


-- ==============================================================================
-- SECTION 3: Refresh planner statistics
-- ==============================================================================
-- ANALYZE after index creation (and after any seed load) so the planner
-- costs the new indexes with current row counts / value distributions.
-- For index-only scans to actually skip the heap, the visibility map must
-- also be current: run VACUUM ANALYZE manually outside a transaction
-- block after seeding (see header). ANALYZE alone does not vacuum.

ANALYZE public.business_permits;
ANALYZE public.complaints;
ANALYZE public.businesses;
ANALYZE public.citizens;
ANALYZE public.staff;
ANALYZE public.departments;


-- ==============================================================================
-- SECTION 4: AFTER -- identical queries, re-measured
-- ==============================================================================
-- These statements are byte-identical to Section 1. Save the full output
-- and compare total cost, execution time, buffer counts, and plan shape
-- (index-only scans, no Sort node) against the BEFORE runs in
-- docs/performance_report.md. Expected shape (verify live): an index-only
-- scan on the partial queue index feeding nested-loop index-only probes
-- into the covering lookup indexes, stopping after 100 rows.
-- ==============================================================================

-- Query 1 (AFTER): Permit compliance queue ------------------------------------
EXPLAIN (ANALYZE, BUFFERS)
SELECT
    p.permit_number,
    p.permit_type,
    p.fee_amount,
    p.penalty_amount,
    p.payment_status,
    p.permit_status,
    p.expiry_date,
    b.business_name,
    b.barangay AS business_barangay,
    c.first_name AS owner_first_name,
    c.last_name  AS owner_last_name,
    s.first_name AS approver_first_name,
    s.last_name  AS approver_last_name
FROM public.business_permits p
JOIN public.businesses b
    ON b.business_id = p.business_id
JOIN public.citizens c
    ON c.citizen_id = p.citizen_id
LEFT JOIN public.staff s
    ON s.staff_id = p.approved_by_staff_id
WHERE p.permit_status = 'APPROVED'
  AND p.payment_status IN ('PENDING', 'OVERDUE')
  AND p.expiry_date >= CURRENT_DATE
  AND p.expiry_date <  CURRENT_DATE + 90
ORDER BY p.expiry_date ASC, p.permit_number ASC
LIMIT 100;

-- Query 2 (AFTER): Complaints operations queue --------------------------------
EXPLAIN (ANALYZE, BUFFERS)
SELECT
    cp.complaint_ticket,
    cp.category,
    cp.priority,
    cp.status,
    cp.incident_date,
    cp.incident_location,
    c.first_name AS complainant_first_name,
    c.last_name  AS complainant_last_name,
    d.department_code,
    d.department_name,
    s.first_name AS assignee_first_name,
    s.last_name  AS assignee_last_name
FROM public.complaints cp
JOIN public.citizens c
    ON c.citizen_id = cp.citizen_id
JOIN public.departments d
    ON d.department_id = cp.department_id
LEFT JOIN public.staff s
    ON s.staff_id = cp.assigned_staff_id
WHERE cp.status IN ('FILED', 'INVESTIGATING')
  AND cp.priority IN ('HIGH', 'CRITICAL')
  AND cp.incident_date >= CURRENT_DATE - 90
  AND cp.incident_date <= CURRENT_DATE
ORDER BY cp.incident_date ASC, cp.complaint_ticket ASC
LIMIT 100;


-- ==============================================================================
-- SECTION 5 (OPTIONAL): Verification -- Phase 2 indexes and their sizes
-- ==============================================================================
-- SELECT indexname,
--        pg_size_pretty(pg_relation_size(indexname::regclass)) AS index_size,
--        indexdef
-- FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND indexname IN ('idx_permits_compliance_queue',
--                     'idx_complaints_ops_queue',
--                     'idx_businesses_id_covering',
--                     'idx_citizens_id_covering',
--                     'idx_staff_id_covering',
--                     'idx_departments_id_covering')
-- ORDER BY indexname;
--
-- Row counts for the report:
-- SELECT 'citizens' AS table_name, count(*) FROM public.citizens
-- UNION ALL SELECT 'businesses', count(*) FROM public.businesses
-- UNION ALL SELECT 'business_permits', count(*) FROM public.business_permits
-- UNION ALL SELECT 'complaints', count(*) FROM public.complaints;
-- ==============================================================================
