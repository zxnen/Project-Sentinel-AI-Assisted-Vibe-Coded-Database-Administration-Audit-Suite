# Project Sentinel: RBAC & Security Testing Methodology

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon  
**Domain:** Municipal Public Services System  

---

## 1. Security Architecture & Threat Model

Project Sentinel addresses the core vulnerability present in typical web applications: **treating UI role labels as database security**. 

```
                                VULNERABLE APPROACH:
[Browser UI] ──(Role: Auditor)──> [Server API] ──(Connects as 'postgres' superuser)──> [Database Engine]
*Risk: If an attacker bypasses the frontend check or injects SQL, they possess full superuser access!*

                              PROJECT SENTINEL APPROACH:
[Browser UI] ──(Role: Auditor)──> [DBA Proxy] ──(Connects as 'audit_readonly')──> [PostgreSQL Engine]
*Result: Even if an injection occurs, PostgreSQL halts with Error 42501 (permission denied).*
```

---

## 2. Test Cases & Verification Assertions

### Test Case 1: Auditor Unauthorized Data Mutation
- **Actor:** `audit_readonly`
- **Objective:** Attempt to execute an `INSERT` statement into `public.citizens`.
- **Command:**
  ```sql
  SET ROLE audit_readonly;
  INSERT INTO public.citizens (first_name, last_name, philsys_id, date_of_birth, gender, civil_status, address_street, barangay, contact_number, email)
  VALUES ('Hacker', 'Auditor', 'PHL-TEST-999', '1990-01-01', 'MALE', 'SINGLE', '123 Fake St', 'Poblacion', '+639170000000', 'audit.unauth@mail.ph');
  ```
- **Expected Assertion:** Transaction aborts immediately. PostgreSQL returns:
  ```
  ERROR: 42501: permission denied for table citizens
  ```
- **Live Defense Proof:** Verified via UI *RBAC Verifier* Test 1 and `npm run test:rbac`.

### Test Case 2: Application User Unauthorized DDL Destruction
- **Actor:** `app_readwrite`
- **Objective:** Attempt to execute a `DROP TABLE` command on `public.complaints`.
- **Command:**
  ```sql
  SET ROLE app_readwrite;
  DROP TABLE public.complaints;
  ```
- **Expected Assertion:** Transaction aborts immediately. PostgreSQL returns:
  ```
  ERROR: 42501: must be owner of table complaints
  ```
- **Live Defense Proof:** Verified via UI *RBAC Verifier* Test 2 and `npm run test:rbac`.

### Test Case 3: DBA Administrator Authorized Operation
- **Actor:** `dba_admin`
- **Objective:** Execute administrative schema query and aggregate row count.
- **Command:**
  ```sql
  SET ROLE dba_admin;
  SELECT count(*) FROM public.citizens;
  ```
- **Expected Assertion:** Query succeeds and returns verified row count.
- **Live Defense Proof:** Verified via UI *RBAC Verifier* Test 3 and `npm run test:rbac`.
