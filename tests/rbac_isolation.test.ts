import { Pool } from 'pg';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '../.env') });

const pool = new Pool({
  host: process.env.TEST_DB_HOST || process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT || process.env.DB_PORT || 5432),
  database: process.env.TEST_DB_NAME || process.env.DB_NAME || 'postgres',
  user: process.env.TEST_DB_USER || process.env.DB_USER || 'postgres',
  password: process.env.TEST_DB_PASSWORD || process.env.DB_PASSWORD,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false
});

async function runRbacIsolationTests() {
  console.log('================================================================');
  console.log('PROJECT SENTINEL: Read-Only RBAC Privilege Verification');
  console.log('================================================================');
  console.log('Safety: this suite reads PostgreSQL privilege catalogs only.');
  console.log('It does not execute INSERT, UPDATE, DELETE, DROP, or TRUNCATE.\n');

  try {
    const result = await pool.query(`
      SELECT
        has_table_privilege('app_readwrite', 'public.citizens', 'SELECT') AS app_raw_citizen_select,
        has_table_privilege('app_readwrite', 'public.v_citizens_masked', 'SELECT') AS app_masked_citizen_select,
        has_table_privilege('app_readwrite', 'public.citizens', 'INSERT') AS app_citizen_insert,
        has_table_privilege('app_readwrite', 'public.citizens', 'UPDATE') AS app_citizen_update,
        has_table_privilege('app_readwrite', 'public.citizens', 'DELETE') AS app_citizen_delete,
        has_table_privilege('app_readwrite', 'public.citizens', 'TRUNCATE') AS app_citizen_truncate,
        has_table_privilege('audit_readonly', 'public.system_audit_logs', 'SELECT') AS audit_raw_log_select,
        has_table_privilege('audit_readonly', 'public.v_system_audit_logs_masked', 'SELECT') AS audit_masked_log_select,
        has_table_privilege('audit_readonly', 'public.citizens', 'INSERT') AS audit_citizen_insert,
        has_table_privilege('audit_readonly', 'public.app_users', 'SELECT') AS audit_app_users_select,
        has_schema_privilege('app_readwrite', 'public', 'CREATE') AS app_schema_create,
        pg_has_role('app_readwrite', 'dba_admin', 'MEMBER') AS app_is_dba_member,
        has_table_privilege('dba_admin', 'public.citizens', 'SELECT') AS dba_raw_citizen_select,
        (
          SELECT pg_catalog.pg_get_userbyid(c.relowner) = 'dba_admin'
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.complaints'::regclass
        ) AS complaints_owned_by_dba;
    `);

    const p = result.rows[0];
    const checks = [
      {
        name: 'app_readwrite raw PII restriction',
        passed: !p.app_raw_citizen_select && p.app_masked_citizen_select,
        detail: `raw SELECT=${p.app_raw_citizen_select}; masked view SELECT=${p.app_masked_citizen_select}`
      },
      {
        name: 'app_readwrite limited DML privileges',
        passed: p.app_citizen_insert && p.app_citizen_update &&
          !p.app_citizen_delete && !p.app_citizen_truncate,
        detail: `INSERT=${p.app_citizen_insert}; UPDATE=${p.app_citizen_update}; DELETE=${p.app_citizen_delete}; TRUNCATE=${p.app_citizen_truncate}`
      },
      {
        name: 'audit_readonly restricted audit access',
        passed: p.audit_masked_log_select && !p.audit_raw_log_select &&
          !p.audit_citizen_insert && !p.audit_app_users_select,
        detail: `masked logs=${p.audit_masked_log_select}; raw logs=${p.audit_raw_log_select}; citizen INSERT=${p.audit_citizen_insert}; app_users SELECT=${p.audit_app_users_select}`
      },
      {
        name: 'app_readwrite cannot create schema objects',
        passed: !p.app_schema_create && !p.app_is_dba_member && p.complaints_owned_by_dba,
        detail: `schema CREATE=${p.app_schema_create}; dba_admin membership=${p.app_is_dba_member}; complaints owned by dba_admin=${p.complaints_owned_by_dba}`
      },
      {
        name: 'dba_admin retains raw table access',
        passed: p.dba_raw_citizen_select,
        detail: `raw citizen SELECT=${p.dba_raw_citizen_select}`
      }
    ];

    let passed = 0;
    let failed = 0;

    for (const check of checks) {
      if (check.passed) {
        console.log(`✓ PASS ${check.name}: ${check.detail}`);
        passed++;
      } else {
        console.error(`✗ FAIL ${check.name}: ${check.detail}`);
        failed++;
      }
    }

    console.log('\n================================================================');
    console.log(`Read-only RBAC verification complete: ${passed} passed, ${failed} failed.`);
    console.log('================================================================');

    if (failed > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

runRbacIsolationTests().catch((error) => {
  console.error('Read-only RBAC verification failed:', error.message);
  process.exitCode = 1;
  void pool.end();
});
