# Project Sentinel: System Architecture & Data Dictionary

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon  
**Domain:** Municipal Public Services System (Quezon Province / Unisan Locale)  

---

## 1. System Overview & Data Flow

Project Sentinel utilizes a **Tiered Hybrid Architecture** separating public presentation, server-side privileged DBA proxy execution, cloud database persistence, and isolated recovery testing:

```
[Web Browser: React + Vite + TypeScript Dashboard]
                       │ HTTPS / WSS
                       ▼
[Server-Side Privileged DBA Proxy & Automation Runner]
   ├── Route & Role Middleware (DBA Admin, App User, Auditor, Developer)
   ├── SQL AST Classifier & Dangerous Command Guard (DROP, ALTER, TRUNCATE)
   └── Secure Isolated Credential Storage
                       │
       ┌───────────────┴───────────────┐
       │ Direct DB Pool (Privileged)   │ PostgREST / RLS
       ▼                               ▼
[Supabase PostgreSQL 15+ Cloud]    [Supabase Auth Engine]
   ├── public schema (10 Core 3NF Tables)
   ├── audit schema (system_audit_logs)
   └── pg_cron in-database automation
```

---

## 2. Relational Schema Data Dictionary (Third Normal Form - 3NF)

### 2.1 Table: `departments`
*Represents official municipal administrative and operating units.*
- `department_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `department_code` (VARCHAR(10), NOT NULL, UNIQUE, e.g. `MAYOR`, `BPLO`, `TREAS`)
- `department_name` (VARCHAR(100), NOT NULL, UNIQUE)
- `location` (VARCHAR(150), NOT NULL)
- `budget` (NUMERIC(14,2), NOT NULL, CHECK: `>= 0.00`)
- `contact_email` (VARCHAR(100), NOT NULL, CHECK: Regex email format)
- `contact_phone` (VARCHAR(20), NOT NULL)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.2 Table: `staff`
*Municipal employees, department administrators, inspectors, and clerks.*
- `staff_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `department_id` (UUID, Foreign Key -> `departments(department_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `employee_number` (VARCHAR(20), NOT NULL, UNIQUE, e.g. `EMP-00100`)
- `first_name` (VARCHAR(50), NOT NULL)
- `last_name` (VARCHAR(50), NOT NULL)
- `email` (VARCHAR(100), NOT NULL, UNIQUE, CHECK: Regex email)
- `phone` (VARCHAR(20), NOT NULL)
- `job_title` (VARCHAR(100), NOT NULL)
- `role_level` (VARCHAR(20), NOT NULL, CHECK: IN (`ADMIN`, `OFFICER`, `CLERK`, `INSPECTOR`))
- `salary` (NUMERIC(10,2), NOT NULL, CHECK: `> 0.00`)
- `is_active` (BOOLEAN, NOT NULL, Default: `TRUE`)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.3 Table: `citizens`
*Primary registry of municipal residents and constituents.*
- `citizen_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `philsys_id` (VARCHAR(30), NOT NULL, UNIQUE, e.g. `PHL-000100-1234`)
- `first_name` (VARCHAR(50), NOT NULL)
- `middle_name` (VARCHAR(50), NULL)
- `last_name` (VARCHAR(50), NOT NULL)
- `date_of_birth` (DATE, NOT NULL, CHECK: `<= CURRENT_DATE`)
- `gender` (VARCHAR(10), NOT NULL, CHECK: IN (`MALE`, `FEMALE`, `OTHER`))
- `civil_status` (VARCHAR(20), NOT NULL, CHECK: IN (`SINGLE`, `MARRIED`, `WIDOWED`, `SEPARATED`))
- `address_street` (VARCHAR(150), NOT NULL)
- `barangay` (VARCHAR(100), NOT NULL)
- `city_municipality` (VARCHAR(100), NOT NULL, Default: `'Unisan'`)
- `province` (VARCHAR(100), NOT NULL, Default: `'Quezon'`)
- `contact_number` (VARCHAR(20), NOT NULL, CHECK: Regex `^(\+639|09)[0-9]{9}$`)
- `email` (VARCHAR(100), NOT NULL, UNIQUE, CHECK: Regex email)
- `is_registered_voter` (BOOLEAN, NOT NULL, Default: `TRUE`)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.4 Table: `businesses`
*Registered commercial establishments and commercial taxpayers.*
- `business_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `citizen_id` (UUID, Foreign Key -> `citizens(citizen_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `business_name` (VARCHAR(150), NOT NULL)
- `trade_name` (VARCHAR(150), NOT NULL)
- `registration_number` (VARCHAR(50), NOT NULL, UNIQUE, e.g. `DTI-2026-000100`)
- `tin_number` (VARCHAR(20), NOT NULL, UNIQUE)
- `business_type` (VARCHAR(50), NOT NULL, CHECK: IN (`SOLE_PROPRIETORSHIP`, `PARTNERSHIP`, `CORPORATION`, `COOPERATIVE`))
- `address_street` (VARCHAR(150), NOT NULL)
- `barangay` (VARCHAR(100), NOT NULL)
- `capital_investment` (NUMERIC(14,2), NOT NULL, CHECK: `>= 0.00`)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.5 Table: `business_permits`
*Municipal regulatory licenses and mayor's permits issued to businesses.*
- `permit_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `business_id` (UUID, Foreign Key -> `businesses(business_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `citizen_id` (UUID, Foreign Key -> `citizens(citizen_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `permit_number` (VARCHAR(30), NOT NULL, UNIQUE, CHECK: Regex `^BP-[0-9]{4}-[0-9]{6}$`)
- `permit_type` (VARCHAR(50), NOT NULL, CHECK: IN (`NEW`, `RENEWAL`, `SPECIAL`))
- `fee_amount` (NUMERIC(10,2), NOT NULL, CHECK: `>= 0.00`)
- `penalty_amount` (NUMERIC(10,2), NOT NULL, Default: `0.00`, CHECK: `>= 0.00`)
- `payment_status` (VARCHAR(20), NOT NULL, CHECK: IN (`PENDING`, `PAID`, `EXEMPT`, `OVERDUE`))
- `permit_status` (VARCHAR(20), NOT NULL, CHECK: IN (`SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `EXPIRED`))
- `issued_date` (DATE, NULL)
- `expiry_date` (DATE, NULL, CHECK: `>= issued_date`)
- `approved_by_staff_id` (UUID, NULL, Foreign Key -> `staff(staff_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.6 Table: `complaints`
*Citizen incident reports, public disturbances, sanitation, and safety grievances.*
- `complaint_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `complaint_ticket` (VARCHAR(30), NOT NULL, UNIQUE, CHECK: Regex `^CMP-[0-9]{4}-[0-9]{6}$`)
- `citizen_id` (UUID, Foreign Key -> `citizens(citizen_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `department_id` (UUID, Foreign Key -> `departments(department_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `assigned_staff_id` (UUID, NULL, Foreign Key -> `staff(staff_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `incident_date` (DATE, NOT NULL)
- `incident_location` (VARCHAR(150), NOT NULL)
- `category` (VARCHAR(50), NOT NULL, CHECK: IN (`SANITATION`, `NOISE`, `TRAFFIC`, `PUBLIC_SAFETY`, `ADMINISTRATIVE`, `ENVIRONMENTAL`, `OTHER`))
- `description` (TEXT, NOT NULL)
- `priority` (VARCHAR(20), NOT NULL, Default: `'MEDIUM'`, CHECK: IN (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`))
- `status` (VARCHAR(20), NOT NULL, Default: `'FILED'`, CHECK: IN (`FILED`, `INVESTIGATING`, `ACTION_TAKEN`, `RESOLVED`, `DISMISSED`))
- `resolution_notes` (TEXT, NULL)
- `resolved_at` (TIMESTAMPTZ, NULL)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.7 Table: `service_requests`
*Public works dispatches, document requests, social welfare requests.*
- `request_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `request_ticket` (VARCHAR(30), NOT NULL, UNIQUE, CHECK: Regex `^SR-[0-9]{4}-[0-9]{6}$`)
- `citizen_id` (UUID, Foreign Key -> `citizens(citizen_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `department_id` (UUID, Foreign Key -> `departments(department_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `assigned_staff_id` (UUID, NULL, Foreign Key -> `staff(staff_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `service_type` (VARCHAR(50), NOT NULL, CHECK: IN (`DOCUMENT_REQUEST`, `INFRASTRUCTURE_REPAIR`, `GARBAGE_COLLECTION`, `HEALTH_SERVICE`, `DISASTER_ASSISTANCE`, `SOCIAL_SERVICE`))
- `description` (TEXT, NOT NULL)
- `urgency` (VARCHAR(20), NOT NULL, Default: `'ROUTINE'`, CHECK: IN (`ROUTINE`, `URGENT`, `EMERGENCY`))
- `status` (VARCHAR(20), NOT NULL, Default: `'SUBMITTED'`, CHECK: IN (`SUBMITTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`))
- `scheduled_date` (DATE, NULL)
- `completed_at` (TIMESTAMPTZ, NULL)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.8 Table: `facilities`
*Public infrastructure, barangay halls, health stations, and municipal buildings.*
- `facility_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `department_id` (UUID, Foreign Key -> `departments(department_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `facility_code` (VARCHAR(20), NOT NULL, UNIQUE, e.g. `FAC-0001`)
- `facility_name` (VARCHAR(150), NOT NULL)
- `facility_type` (VARCHAR(50), NOT NULL, CHECK: IN (`BARANGAY_HALL`, `HEALTH_CENTER`, `PUBLIC_MARKET`, `EVACUATION_CENTER`, `SPORTS_COMPLEX`, `MUNICIPAL_HALL`, `CIVIC_CENTER`))
- `location_address` (VARCHAR(150), NOT NULL)
- `barangay` (VARCHAR(100), NOT NULL)
- `capacity` (INT, NOT NULL, CHECK: `> 0`)
- `status` (VARCHAR(20), NOT NULL, Default: `'OPERATIONAL'`, CHECK: IN (`OPERATIONAL`, `UNDER_MAINTENANCE`, `DECOMMISSIONED`))
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.9 Table: `assets`
*Capital equipment, vehicles, heavy machinery, and office IT systems.*
- `asset_id` (UUID, Primary Key, Default: `uuid_generate_v4()`)
- `facility_id` (UUID, NULL, Foreign Key -> `facilities(facility_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `department_id` (UUID, Foreign Key -> `departments(department_id)` ON DELETE RESTRICT ON UPDATE CASCADE)
- `asset_tag` (VARCHAR(30), NOT NULL, UNIQUE, e.g. `AST-2026-000100`)
- `asset_name` (VARCHAR(150), NOT NULL)
- `category` (VARCHAR(50), NOT NULL, CHECK: IN (`VEHICLE`, `EQUIPMENT`, `FURNITURE`, `IT_ELECTRONICS`, `MACHINERY`, `EMERGENCY_SUPPLY`))
- `purchase_date` (DATE, NOT NULL)
- `acquisition_cost` (NUMERIC(12,2), NOT NULL, CHECK: `>= 0.00`)
- `current_value` (NUMERIC(12,2), NOT NULL, CHECK: `>= 0.00`)
- `condition` (VARCHAR(20), NOT NULL, Default: `'GOOD'`, CHECK: IN (`EXCELLENT`, `GOOD`, `FAIR`, `DAMAGED`, `SCRAP`))
- `is_active` (BOOLEAN, NOT NULL, Default: `TRUE`)
- `created_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`)
- `updated_at` (TIMESTAMPTZ, Default: `CURRENT_TIMESTAMP`, Trigger-Updated)

### 2.10 Table: `system_audit_logs`
*Immutable system-wide compliance and activity audit trail.*
- `audit_id` (BIGSERIAL, Primary Key)
- `table_name` (VARCHAR(50), NOT NULL)
- `record_id` (VARCHAR(100), NULL)
- `action_type` (VARCHAR(100), NOT NULL, CHECK: IN (`INSERT`, `UPDATE`, `DELETE`, `DDL`, `AUTH`, `SECURITY`, `ACCESS_DENIED`, `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `LOGOUT`, `ACCOUNT_CREATED`, `ACCOUNT_STATUS_CHANGED`, `PASSWORD_RESET`, `ROLE_CHANGED`))
- `old_values` (JSONB, NULL)
- `new_values` (JSONB, NULL)
- `database_user` (VARCHAR(50), NOT NULL, Default: `CURRENT_USER`)
- `application_user` (VARCHAR(100), NULL)
- `client_ip` (INET, NULL)
- `query_text` (TEXT, NULL)
- `timestamp` (TIMESTAMPTZ, NOT NULL, Default: `CURRENT_TIMESTAMP`)
- `status` (VARCHAR(20), NOT NULL, Default: `'SUCCESS'`)

---

## 3. Referential Integrity Matrix (ERD Relationships)

| Parent Table | Child Table | Foreign Key Column | ON DELETE | ON UPDATE | Cardinality |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `departments` | `staff` | `department_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `citizens` | `businesses` | `citizen_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `businesses` | `business_permits` | `business_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `citizens` | `business_permits` | `citizen_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `staff` | `business_permits` | `approved_by_staff_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `citizens` | `complaints` | `citizen_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `departments` | `complaints` | `department_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `staff` | `complaints` | `assigned_staff_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `citizens` | `service_requests`| `citizen_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `departments` | `service_requests`| `department_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `staff` | `service_requests`| `assigned_staff_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `departments` | `facilities` | `department_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `facilities` | `assets` | `facility_id` | `RESTRICT` | `CASCADE` | 1 to Many |
| `departments` | `assets` | `department_id` | `RESTRICT` | `CASCADE` | 1 to Many |
