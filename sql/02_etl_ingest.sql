-- ==============================================================================
-- PROJECT SENTINEL: 02_etl_ingest.sql
-- Course: COMP 018 - Database Administration | PUP Unisan Campus
-- Instructor: Ryan P. Villalon
-- Description: Staging utilities, cleansing functions, and integrity verification
--              queries for transactional ETL batch ingestion.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. DATA CLEANSING & NORMALIZATION FUNCTIONS
-- ------------------------------------------------------------------------------

-- Clean and standardize Philippine contact numbers to E.164 format (+639XXXXXXXXX)
CREATE OR REPLACE FUNCTION clean_ph_phone(raw_phone TEXT)
RETURNS TEXT AS $$
DECLARE
    cleaned TEXT;
BEGIN
    IF raw_phone IS NULL THEN
        RETURN NULL;
    END IF;
    -- Remove all non-digits except leading plus
    cleaned := regexp_replace(raw_phone, '[^0-9+]', '', 'g');
    -- Normalize 09XXXXXXXXX to +639XXXXXXXXX
    IF cleaned ~ '^09[0-9]{9}$' THEN
        cleaned := '+63' || substring(cleaned from 2);
    -- Normalize 9XXXXXXXXX to +639XXXXXXXXX
    ELSIF cleaned ~ '^9[0-9]{9}$' THEN
        cleaned := '+63' || cleaned;
    -- Already in +639XXXXXXXXX format
    ELSIF cleaned ~ '^\+639[0-9]{9}$' THEN
        NULL;
    ELSE
        -- Return null if completely unparseable
        RETURN NULL;
    END IF;
    RETURN cleaned;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Clean and normalize email addresses (lowercase, trim whitespace)
CREATE OR REPLACE FUNCTION clean_email(raw_email TEXT)
RETURNS TEXT AS $$
BEGIN
    IF raw_email IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN lower(trim(raw_email));
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ------------------------------------------------------------------------------
-- 2. INTEGRITY VERIFICATION QUERIES (Live Defense Checkpoint)
-- ------------------------------------------------------------------------------

-- Query 1: Table row counts (Assert each exceeds 500 records)
CREATE OR REPLACE VIEW v_table_row_counts AS
SELECT 
    schemaname,
    relname AS table_name,
    n_live_tup AS estimated_rows
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY n_live_tup DESC;

-- Query 2: Exact row count validation function
CREATE OR REPLACE FUNCTION verify_core_table_counts()
RETURNS TABLE(table_name text, actual_count bigint, passes_500_threshold boolean) AS $$
DECLARE
    tbl text;
    cnt bigint;
BEGIN
    FOR tbl IN VALUES 
        ('departments'), ('staff'), ('citizens'), ('businesses'), 
        ('business_permits'), ('complaints'), ('service_requests'), 
        ('facilities'), ('assets')
    LOOP
        EXECUTE format('SELECT count(*) FROM public.%I', tbl) INTO cnt;
        table_name := tbl;
        actual_count := cnt;
        passes_500_threshold := (cnt >= 500);
        RETURN NEXT;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Query 3: Foreign Key Orphan Check (Zero orphan references)
CREATE OR REPLACE FUNCTION check_zero_orphan_records()
RETURNS TABLE(relationship text, orphan_count bigint, status text) AS $$
DECLARE
    cnt bigint;
BEGIN
    -- 1. Staff without valid Department
    SELECT count(*) INTO cnt FROM public.staff s 
    LEFT JOIN public.departments d ON s.department_id = d.department_id WHERE d.department_id IS NULL;
    relationship := 'staff -> departments'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;

    -- 2. Businesses without valid Citizen
    SELECT count(*) INTO cnt FROM public.businesses b 
    LEFT JOIN public.citizens c ON b.citizen_id = c.citizen_id WHERE c.citizen_id IS NULL;
    relationship := 'businesses -> citizens'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;

    -- 3. Business Permits without valid Business
    SELECT count(*) INTO cnt FROM public.business_permits p 
    LEFT JOIN public.businesses b ON p.business_id = b.business_id WHERE b.business_id IS NULL;
    relationship := 'business_permits -> businesses'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;

    -- 4. Complaints without valid Citizen
    SELECT count(*) INTO cnt FROM public.complaints cmp 
    LEFT JOIN public.citizens c ON cmp.citizen_id = c.citizen_id WHERE c.citizen_id IS NULL;
    relationship := 'complaints -> citizens'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;

    -- 5. Service Requests without valid Citizen
    SELECT count(*) INTO cnt FROM public.service_requests sr 
    LEFT JOIN public.citizens c ON sr.citizen_id = c.citizen_id WHERE c.citizen_id IS NULL;
    relationship := 'service_requests -> citizens'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;

    -- 6. Facilities without valid Department
    SELECT count(*) INTO cnt FROM public.facilities f 
    LEFT JOIN public.departments d ON f.department_id = d.department_id WHERE d.department_id IS NULL;
    relationship := 'facilities -> departments'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;

    -- 7. Assets without valid Department
    SELECT count(*) INTO cnt FROM public.assets a 
    LEFT JOIN public.departments d ON a.department_id = d.department_id WHERE d.department_id IS NULL;
    relationship := 'assets -> departments'; orphan_count := cnt;
    status := CASE WHEN cnt = 0 THEN 'PASS (Zero Orphans)' ELSE 'FAIL (Orphans Detected)' END;
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;
