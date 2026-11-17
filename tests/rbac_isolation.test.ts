import { Pool, PoolClient } from 'pg';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '../.env') });

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'postgres',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false
});

async function runRbacIsolationTests() {
  console.log('================================================================');
  console.log('PROJECT SENTINEL: Live Defense RBAC Engine Isolation Tests');
  console.log('================================================================');

  const client: PoolClient = await pool.connect();
  let passed = 0;
  let failed = 0;

  try {
    // --------------------------------------------------------------------------
    // TEST 1: audit_readonly attempts INSERT (Must raise 42501 permission denied)
    // --------------------------------------------------------------------------
    console.log('\n[TEST 1] Role "audit_readonly" attempting INSERT into citizens...');
    try {
      await client.query('SET ROLE audit_readonly;');
      await client.query(`
        INSERT INTO public.citizens (first_name, last_name, philsys_id, date_of_birth, gender, civil_status, address_street, barangay, contact_number, email)
        VALUES ('Hacker', 'Auditor', 'PHL-TEST-000', '1995-05-15', 'MALE', 'SINGLE', 'Test Street', 'Poblacion', '+639171234567', 'hacker@mail.ph');
      `);
      console.error('  ✗ SECURITY FAILURE: audit_readonly was permitted to INSERT!');
      failed++;
    } catch (err: any) {
      if (err.code === '42501' || err.message.includes('permission denied')) {
        console.log(`  ✓ ASSERTION PASSED: PostgreSQL rejected with Code 42501: "${err.message}"`);
        passed++;
      } else {
        console.error(`  ✗ UNEXPECTED ERROR: ${err.message}`);
        failed++;
      }
    } finally {
      await client.query('RESET ROLE;').catch(() => {});
    }

    // --------------------------------------------------------------------------
    // TEST 2: app_readwrite attempts DROP TABLE (Must raise 42501 permission denied/must be owner)
    // --------------------------------------------------------------------------
    console.log('\n[TEST 2] Role "app_readwrite" attempting DROP TABLE complaints...');
    try {
      await client.query('SET ROLE app_readwrite;');
      await client.query('DROP TABLE public.complaints;');
      console.error('  ✗ SECURITY FAILURE: app_readwrite was permitted to DROP TABLE!');
      failed++;
    } catch (err: any) {
      if (err.code === '42501' || err.message.includes('must be owner') || err.message.includes('permission denied')) {
        console.log(`  ✓ ASSERTION PASSED: PostgreSQL rejected with Code 42501: "${err.message}"`);
        passed++;
      } else {
        console.error(`  ✗ UNEXPECTED ERROR: ${err.message}`);
        failed++;
      }
    } finally {
      await client.query('RESET ROLE;').catch(() => {});
    }

    // --------------------------------------------------------------------------
    // TEST 3: dba_admin executes administrative query (Must succeed)
    // --------------------------------------------------------------------------
    console.log('\n[TEST 3] Role "dba_admin" executing administrative SELECT count(*)...');
    try {
      await client.query('SET ROLE dba_admin;');
      const adminRes = await client.query('SELECT count(*) as count FROM public.citizens;');
      console.log(`  ✓ ASSERTION PASSED: dba_admin executed query. Row count verified: ${adminRes.rows[0].count}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ dba_admin query failed: ${err.message}`);
      failed++;
    } finally {
      await client.query('RESET ROLE;').catch(() => {});
    }

    console.log('\n================================================================');
    console.log(`RBAC Test Suite Complete: ${passed} assertions passed, ${failed} failed.`);
    console.log('================================================================');
  } finally {
    client.release();
    await pool.end();
  }
}

runRbacIsolationTests().catch(err => {
  console.error('RBAC test runner terminated with error:', err.message);
  process.exit(1);
});
