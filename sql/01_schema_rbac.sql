-- ==============================================================================
-- PROJECT SENTINEL: 01_schema_rbac.sql
-- Course: COMP 018 - Database Administration | PUP Unisan Campus
-- Instructor: Ryan P. Villalon
-- Description: Third Normal Form (3NF) relational schema for Municipal Public
--              Services System (10 tables) and 3 distinct PostgreSQL engine roles.
-- ==============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";

-- ------------------------------------------------------------------------------
-- 1. UTILITY FUNCTIONS & TIMESTAMP TRIGGERS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION update_timestamp_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------------------------
-- 2. TABLE 1: DEPARTMENTS (Municipal Organizational Units)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
    department_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    department_code VARCHAR(10) NOT NULL,
    department_name VARCHAR(100) NOT NULL,
    location VARCHAR(150) NOT NULL,
    budget NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    contact_email VARCHAR(100) NOT NULL,
    contact_phone VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_dept_code UNIQUE (department_code),
    CONSTRAINT uq_dept_name UNIQUE (department_name),
    CONSTRAINT chk_dept_budget CHECK (budget >= 0.00),
    CONSTRAINT chk_dept_email CHECK (contact_email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
);

-- ------------------------------------------------------------------------------
-- 3. TABLE 2: STAFF (Municipal Officers, Clerks, Inspectors, Administrators)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff (
    staff_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    department_id UUID NOT NULL,
    employee_number VARCHAR(20) NOT NULL,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NOT NULL,
    email VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    job_title VARCHAR(100) NOT NULL,
    role_level VARCHAR(20) NOT NULL DEFAULT 'CLERK',
    salary NUMERIC(10,2) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_staff_employee_no UNIQUE (employee_number),
    CONSTRAINT uq_staff_email UNIQUE (email),
    CONSTRAINT chk_staff_salary CHECK (salary > 0.00),
    CONSTRAINT chk_staff_role CHECK (role_level IN ('ADMIN', 'OFFICER', 'CLERK', 'INSPECTOR')),
    CONSTRAINT chk_staff_email CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
    CONSTRAINT fk_staff_department FOREIGN KEY (department_id)
        REFERENCES public.departments(department_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 4. TABLE 3: CITIZENS (Resident Registry - Primary Legal Constituents)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.citizens (
    citizen_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    philsys_id VARCHAR(30) NOT NULL,
    first_name VARCHAR(50) NOT NULL,
    middle_name VARCHAR(50),
    last_name VARCHAR(50) NOT NULL,
    date_of_birth DATE NOT NULL,
    gender VARCHAR(10) NOT NULL,
    civil_status VARCHAR(20) NOT NULL,
    address_street VARCHAR(150) NOT NULL,
    barangay VARCHAR(100) NOT NULL,
    city_municipality VARCHAR(100) NOT NULL DEFAULT 'Unisan',
    province VARCHAR(100) NOT NULL DEFAULT 'Quezon',
    contact_number VARCHAR(20) NOT NULL,
    email VARCHAR(100) NOT NULL,
    is_registered_voter BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_citizen_philsys UNIQUE (philsys_id),
    CONSTRAINT uq_citizen_email UNIQUE (email),
    CONSTRAINT chk_citizen_gender CHECK (gender IN ('MALE', 'FEMALE', 'OTHER')),
    CONSTRAINT chk_citizen_civil_status CHECK (civil_status IN ('SINGLE', 'MARRIED', 'WIDOWED', 'SEPARATED')),
    CONSTRAINT chk_citizen_dob CHECK (date_of_birth <= CURRENT_DATE),
    CONSTRAINT chk_citizen_contact CHECK (contact_number ~* '^(\+639|09)[0-9]{9}$'),
    CONSTRAINT chk_citizen_email CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
);

-- ------------------------------------------------------------------------------
-- 5. TABLE 4: BUSINESSES (Registered Commercial Entities)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.businesses (
    business_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    citizen_id UUID NOT NULL,
    business_name VARCHAR(150) NOT NULL,
    trade_name VARCHAR(150) NOT NULL,
    registration_number VARCHAR(50) NOT NULL,
    tin_number VARCHAR(20) NOT NULL,
    business_type VARCHAR(50) NOT NULL,
    address_street VARCHAR(150) NOT NULL,
    barangay VARCHAR(100) NOT NULL,
    capital_investment NUMERIC(14,2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_business_registration UNIQUE (registration_number),
    CONSTRAINT uq_business_tin UNIQUE (tin_number),
    CONSTRAINT chk_business_capital CHECK (capital_investment >= 0.00),
    CONSTRAINT chk_business_type CHECK (business_type IN ('SOLE_PROPRIETORSHIP', 'PARTNERSHIP', 'CORPORATION', 'COOPERATIVE')),
    CONSTRAINT fk_business_citizen FOREIGN KEY (citizen_id)
        REFERENCES public.citizens(citizen_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 6. TABLE 5: BUSINESS_PERMITS (Municipal Regulatory Permits & Licenses)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_permits (
    permit_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL,
    citizen_id UUID NOT NULL,
    permit_number VARCHAR(30) NOT NULL,
    permit_type VARCHAR(50) NOT NULL,
    fee_amount NUMERIC(10,2) NOT NULL,
    penalty_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    permit_status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
    issued_date DATE,
    expiry_date DATE,
    approved_by_staff_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_permit_number UNIQUE (permit_number),
    CONSTRAINT chk_permit_number_format CHECK (permit_number ~* '^BP-[0-9]{4}-[0-9]{6}$'),
    CONSTRAINT chk_permit_fee CHECK (fee_amount >= 0.00),
    CONSTRAINT chk_permit_penalty CHECK (penalty_amount >= 0.00),
    CONSTRAINT chk_permit_type CHECK (permit_type IN ('NEW', 'RENEWAL', 'SPECIAL')),
    CONSTRAINT chk_permit_payment_status CHECK (payment_status IN ('PENDING', 'PAID', 'EXEMPT', 'OVERDUE')),
    CONSTRAINT chk_permit_status CHECK (permit_status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED')),
    CONSTRAINT chk_permit_dates CHECK (expiry_date IS NULL OR issued_date IS NULL OR expiry_date >= issued_date),
    CONSTRAINT fk_permit_business FOREIGN KEY (business_id)
        REFERENCES public.businesses(business_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_permit_citizen FOREIGN KEY (citizen_id)
        REFERENCES public.citizens(citizen_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_permit_staff FOREIGN KEY (approved_by_staff_id)
        REFERENCES public.staff(staff_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 7. TABLE 6: COMPLAINTS (Citizen Incident Reports & Public Grievances)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.complaints (
    complaint_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    complaint_ticket VARCHAR(30) NOT NULL,
    citizen_id UUID NOT NULL,
    department_id UUID NOT NULL,
    assigned_staff_id UUID,
    incident_date DATE NOT NULL,
    incident_location VARCHAR(150) NOT NULL,
    category VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    status VARCHAR(20) NOT NULL DEFAULT 'FILED',
    resolution_notes TEXT,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_complaint_ticket UNIQUE (complaint_ticket),
    CONSTRAINT chk_complaint_ticket_fmt CHECK (complaint_ticket ~* '^CMP-[0-9]{4}-[0-9]{6}$'),
    CONSTRAINT chk_complaint_category CHECK (category IN ('SANITATION', 'NOISE', 'TRAFFIC', 'PUBLIC_SAFETY', 'ADMINISTRATIVE', 'ENVIRONMENTAL', 'OTHER')),
    CONSTRAINT chk_complaint_priority CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT chk_complaint_status CHECK (status IN ('FILED', 'INVESTIGATING', 'ACTION_TAKEN', 'RESOLVED', 'DISMISSED')),
    CONSTRAINT fk_complaint_citizen FOREIGN KEY (citizen_id)
        REFERENCES public.citizens(citizen_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_complaint_dept FOREIGN KEY (department_id)
        REFERENCES public.departments(department_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_complaint_staff FOREIGN KEY (assigned_staff_id)
        REFERENCES public.staff(staff_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 8. TABLE 7: SERVICE_REQUESTS (Public Service & Utility Dispatches)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_requests (
    request_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    request_ticket VARCHAR(30) NOT NULL,
    citizen_id UUID NOT NULL,
    department_id UUID NOT NULL,
    assigned_staff_id UUID,
    service_type VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    urgency VARCHAR(20) NOT NULL DEFAULT 'ROUTINE',
    status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
    scheduled_date DATE,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_service_ticket UNIQUE (request_ticket),
    CONSTRAINT chk_service_ticket_fmt CHECK (request_ticket ~* '^SR-[0-9]{4}-[0-9]{6}$'),
    CONSTRAINT chk_service_type CHECK (service_type IN ('DOCUMENT_REQUEST', 'INFRASTRUCTURE_REPAIR', 'GARBAGE_COLLECTION', 'HEALTH_SERVICE', 'DISASTER_ASSISTANCE', 'SOCIAL_SERVICE')),
    CONSTRAINT chk_service_urgency CHECK (urgency IN ('ROUTINE', 'URGENT', 'EMERGENCY')),
    CONSTRAINT chk_service_status CHECK (status IN ('SUBMITTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT fk_service_citizen FOREIGN KEY (citizen_id)
        REFERENCES public.citizens(citizen_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_service_dept FOREIGN KEY (department_id)
        REFERENCES public.departments(department_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_service_staff FOREIGN KEY (assigned_staff_id)
        REFERENCES public.staff(staff_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 9. TABLE 8: FACILITIES (Municipal Public Assets & Buildings)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facilities (
    facility_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    department_id UUID NOT NULL,
    facility_code VARCHAR(20) NOT NULL,
    facility_name VARCHAR(150) NOT NULL,
    facility_type VARCHAR(50) NOT NULL,
    location_address VARCHAR(150) NOT NULL,
    barangay VARCHAR(100) NOT NULL,
    capacity INT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPERATIONAL',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_facility_code UNIQUE (facility_code),
    CONSTRAINT chk_facility_capacity CHECK (capacity > 0),
    CONSTRAINT chk_facility_type CHECK (facility_type IN ('BARANGAY_HALL', 'HEALTH_CENTER', 'PUBLIC_MARKET', 'EVACUATION_CENTER', 'SPORTS_COMPLEX', 'MUNICIPAL_HALL', 'CIVIC_CENTER')),
    CONSTRAINT chk_facility_status CHECK (status IN ('OPERATIONAL', 'UNDER_MAINTENANCE', 'DECOMMISSIONED')),
    CONSTRAINT fk_facility_dept FOREIGN KEY (department_id)
        REFERENCES public.departments(department_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 10. TABLE 9: ASSETS (Municipal Equipment, Vehicles, and Hardware)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assets (
    asset_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    facility_id UUID,
    department_id UUID NOT NULL,
    asset_tag VARCHAR(30) NOT NULL,
    asset_name VARCHAR(150) NOT NULL,
    category VARCHAR(50) NOT NULL,
    purchase_date DATE NOT NULL,
    acquisition_cost NUMERIC(12,2) NOT NULL,
    current_value NUMERIC(12,2) NOT NULL,
    condition VARCHAR(20) NOT NULL DEFAULT 'GOOD',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_asset_tag UNIQUE (asset_tag),
    CONSTRAINT chk_asset_acq_cost CHECK (acquisition_cost >= 0.00),
    CONSTRAINT chk_asset_curr_val CHECK (current_value >= 0.00),
    CONSTRAINT chk_asset_category CHECK (category IN ('VEHICLE', 'EQUIPMENT', 'FURNITURE', 'IT_ELECTRONICS', 'MACHINERY', 'EMERGENCY_SUPPLY')),
    CONSTRAINT chk_asset_condition CHECK (condition IN ('EXCELLENT', 'GOOD', 'FAIR', 'DAMAGED', 'SCRAP')),
    CONSTRAINT fk_asset_facility FOREIGN KEY (facility_id)
        REFERENCES public.facilities(facility_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,
    CONSTRAINT fk_asset_dept FOREIGN KEY (department_id)
        REFERENCES public.departments(department_id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- ------------------------------------------------------------------------------
-- 11. TABLE 10: SYSTEM_AUDIT_LOGS (Enterprise Audit Trail & Compliance)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_audit_logs (
    audit_id BIGSERIAL PRIMARY KEY,
    table_name VARCHAR(50) NOT NULL,
    record_id VARCHAR(100),
    action_type VARCHAR(100) NOT NULL,
    old_values JSONB,
    new_values JSONB,
    database_user VARCHAR(50) NOT NULL DEFAULT CURRENT_USER,
    application_user VARCHAR(100),
    client_ip INET,
    query_text TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    CONSTRAINT chk_audit_action CHECK (action_type IN (
        'INSERT', 'UPDATE', 'DELETE', 'DDL', 'AUTH', 'SECURITY', 'ACCESS_DENIED',
        'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'LOGOUT', 'ACCOUNT_CREATED',
        'ACCOUNT_STATUS_CHANGED', 'PASSWORD_RESET', 'ROLE_CHANGED',
        'SQL_EXECUTION', 'SQL_EXECUTION_FAILED'
    ))
);

-- ------------------------------------------------------------------------------
-- 12. ATTACH AUTOMATIC TIMESTAMP UPDATERS
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' 
        AND tablename IN ('departments', 'staff', 'citizens', 'businesses', 'business_permits', 'complaints', 'service_requests', 'facilities', 'assets')
    LOOP
        EXECUTE format('
            DROP TRIGGER IF EXISTS trg_update_timestamp_%I ON public.%I;
            CREATE TRIGGER trg_update_timestamp_%I
            BEFORE UPDATE ON public.%I
            FOR EACH ROW
            EXECUTE FUNCTION update_timestamp_column();
        ', tbl, tbl, tbl, tbl);
    END LOOP;
END;
$$;

-- ------------------------------------------------------------------------------
-- 13. INDEXING STRATEGY (High-Cardinality Foreign Keys & Filter Patterns)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_staff_department_id ON public.staff(department_id);
CREATE INDEX IF NOT EXISTS idx_citizens_barangay ON public.citizens(barangay);
CREATE INDEX IF NOT EXISTS idx_businesses_citizen_id ON public.businesses(citizen_id);
CREATE INDEX IF NOT EXISTS idx_permits_business_id ON public.business_permits(business_id);
CREATE INDEX IF NOT EXISTS idx_permits_citizen_id ON public.business_permits(citizen_id);
CREATE INDEX IF NOT EXISTS idx_permits_status ON public.business_permits(permit_status);
CREATE INDEX IF NOT EXISTS idx_complaints_citizen_id ON public.complaints(citizen_id);
CREATE INDEX IF NOT EXISTS idx_complaints_dept_status ON public.complaints(department_id, status);
CREATE INDEX IF NOT EXISTS idx_service_citizen_id ON public.service_requests(citizen_id);
CREATE INDEX IF NOT EXISTS idx_service_dept_status ON public.service_requests(department_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_table_timestamp ON public.system_audit_logs(table_name, timestamp DESC);

-- ------------------------------------------------------------------------------
-- 14. DATABASE ROLES & ACCESS CONTROL (Least-Privilege RBAC)
-- ------------------------------------------------------------------------------

-- Create three distinct PostgreSQL login accounts.
-- Configure passwords separately using psql's \password command.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dba_admin') THEN
        CREATE ROLE dba_admin LOGIN;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readwrite') THEN
        CREATE ROLE app_readwrite LOGIN;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_readonly') THEN
        CREATE ROLE audit_readonly LOGIN;
    END IF;
END
$$;

ALTER ROLE dba_admin LOGIN;
ALTER ROLE app_readwrite LOGIN;
ALTER ROLE audit_readonly LOGIN;

-- Allow the current database administrator to transfer project ownership.
GRANT dba_admin TO postgres;

-- DBA administrative access.
GRANT USAGE, CREATE ON SCHEMA public TO dba_admin;

ALTER TABLE public.departments OWNER TO dba_admin;
ALTER TABLE public.staff OWNER TO dba_admin;
ALTER TABLE public.citizens OWNER TO dba_admin;
ALTER TABLE public.businesses OWNER TO dba_admin;
ALTER TABLE public.business_permits OWNER TO dba_admin;
ALTER TABLE public.complaints OWNER TO dba_admin;
ALTER TABLE public.service_requests OWNER TO dba_admin;
ALTER TABLE public.facilities OWNER TO dba_admin;
ALTER TABLE public.assets OWNER TO dba_admin;
ALTER TABLE public.system_audit_logs OWNER TO dba_admin;

ALTER FUNCTION public.update_timestamp_column() OWNER TO dba_admin;

-- Remove previous application and auditor table permissions.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public
FROM app_readwrite, audit_readonly;

REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public
FROM app_readwrite, audit_readonly;

-- Application: operational tables only.
GRANT USAGE ON SCHEMA public TO app_readwrite;

GRANT SELECT, INSERT, UPDATE ON
    public.departments,
    public.staff,
    public.citizens,
    public.businesses,
    public.business_permits,
    public.complaints,
    public.service_requests,
    public.facilities,
    public.assets
TO app_readwrite;

-- Auditor: audit logs only.
GRANT USAGE ON SCHEMA public TO audit_readonly;
GRANT SELECT ON public.system_audit_logs TO audit_readonly;

-- Neither account can create objects in the project schema.
REVOKE CREATE ON SCHEMA public FROM app_readwrite, audit_readonly;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
