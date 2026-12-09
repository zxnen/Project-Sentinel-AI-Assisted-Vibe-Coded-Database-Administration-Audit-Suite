import { Pool } from 'pg';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '../.env') });

if (process.env.RUN_MUTATING_INTEGRATION_TESTS !== 'true' ||
    process.env.TEST_DATABASE_ISOLATED !== 'true') {
  throw new Error(
    'This integration test creates and updates accounts. Set RUN_MUTATING_INTEGRATION_TESTS=true and TEST_DATABASE_ISOLATED=true only when the API is connected to a disposable test database.'
  );
}

const sysdevUsername = process.env.TEST_SYSDEV_USERNAME || 'sysdev';
const sysdevPassword = process.env.TEST_SYSDEV_PASSWORD;
if (!sysdevPassword) {
  throw new Error('Set TEST_SYSDEV_PASSWORD in your private test environment.');
}

const API_BASE = process.env.TEST_API_BASE || 'http://localhost:3001';

const pool = new Pool({
  host: process.env.TEST_DB_HOST || process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT || process.env.DB_PORT || 5432),
  database: process.env.TEST_DB_NAME || process.env.DB_NAME || 'postgres',
  user: process.env.TEST_DB_USER || process.env.DB_USER || 'postgres',
  password: process.env.TEST_DB_PASSWORD || process.env.DB_PASSWORD,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false
});

let cleanupUsername: string | null = null;

async function runAuditVerification() {
  console.log('================================================================');
  console.log('PROJECT SENTINEL: Audit Logging Schema & Event Verification');
  console.log('================================================================\n');

  const initialCountRes = await pool.query('SELECT COUNT(*) FROM public.system_audit_logs;');
  const initialCount = parseInt(initialCountRes.rows[0].count);
  console.log(`Initial audit logs in database: ${initialCount}\n`);

  // 1. Verify Login (LOGIN_SUCCESS audit log)
  console.log('[STEP 1] Testing Login & LOGIN_SUCCESS audit log...');
  const loginRes = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: sysdevUsername, password: sysdevPassword })
  });
  if (!loginRes.ok) throw new Error(`Login failed with status ${loginRes.status}`);
  const { token } = await loginRes.json();
  console.log('  ✓ Login succeeded (200)');

  // 2. Verify Account Creation (ACCOUNT_CREATED audit log)
  console.log('\n[STEP 2] Testing User Provisioning & ACCOUNT_CREATED audit log...');
  const testUsername = `test_audit_${Date.now()}`;
  cleanupUsername = testUsername;
  const createRes = await fetch(`${API_BASE}/api/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      username: testUsername,
      email: `${testUsername}@unisan.gov.ph`,
      full_name: 'Audit Schema Test Account',
      role: 'application_user',
      password: 'StrongTestPass!123'
    })
  });
  if (!createRes.ok) {
    const err = await createRes.json();
    throw new Error(`Account creation failed: ${JSON.stringify(err)}`);
  }
  const createData = await createRes.json();
  const newUserId = createData.user.user_id;
  console.log(`  ✓ Account created: ${testUsername} (ID: ${newUserId})`);

  // 3. Verify Account Status Change (ACCOUNT_STATUS_CHANGED audit log - 22 chars!)
  console.log('\n[STEP 3] Testing Status Toggle & ACCOUNT_STATUS_CHANGED audit log (22 characters)...');
  const disableRes = await fetch(`${API_BASE}/api/admin/users/${newUserId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ is_active: false })
  });
  if (!disableRes.ok) {
    const err = await disableRes.json();
    throw new Error(`Account disable failed: ${JSON.stringify(err)}`);
  }
  console.log('  ✓ Account disabled successfully (200)');

  const enableRes = await fetch(`${API_BASE}/api/admin/users/${newUserId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ is_active: true })
  });
  if (!enableRes.ok) {
    const err = await enableRes.json();
    throw new Error(`Account re-enable failed: ${JSON.stringify(err)}`);
  }
  console.log('  ✓ Account re-enabled successfully (200)');

  // 4. Verify Password Reset (PASSWORD_RESET audit log)
  console.log('\n[STEP 4] Testing Password Reset & PASSWORD_RESET audit log...');
  const resetRes = await fetch(`${API_BASE}/api/admin/users/${newUserId}/reset-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ new_password: 'NewStrongPassword#2026' })
  });
  if (!resetRes.ok) {
    const err = await resetRes.json();
    throw new Error(`Password reset failed: ${JSON.stringify(err)}`);
  }
  console.log('  ✓ Password reset successfully (200)');

  // 5. Verify Logout (LOGOUT audit log)
  console.log('\n[STEP 5] Testing Logout & LOGOUT audit log...');
  const logoutRes = await fetch(`${API_BASE}/api/auth/logout`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` }
  });
  if (!logoutRes.ok) throw new Error(`Logout failed with status ${logoutRes.status}`);
  console.log('  ✓ Logout succeeded (200)');

  // 6. Direct Database Audit Inspection
  console.log('\n[STEP 6] Inspecting live system_audit_logs records in PostgreSQL...');
  const recentLogsRes = await pool.query(`
    SELECT audit_id, table_name, action_type, application_user, status, timestamp
    FROM public.system_audit_logs
    ORDER BY audit_id DESC
    LIMIT 6;
  `);

  console.log('Recent audit events recorded in database:');
  for (const row of recentLogsRes.rows) {
    console.log(`  - [ID ${row.audit_id}] ${row.action_type.padEnd(24)} | User: ${row.application_user.padEnd(12)} | Status: ${row.status}`);
  }

  // Assert expected events exist in recent entries
  const recentActionTypes = recentLogsRes.rows.map(r => r.action_type);
  const requiredEvents = [
    'LOGOUT',
    'PASSWORD_RESET',
    'ACCOUNT_STATUS_CHANGED',
    'ACCOUNT_CREATED',
    'LOGIN_SUCCESS'
  ];

  let allFound = true;
  for (const ev of requiredEvents) {
    const exists = recentActionTypes.includes(ev);
    if (exists) {
      console.log(`  ✓ Found expected audit event: ${ev}`);
    } else {
      console.error(`  ✗ Missing expected audit event: ${ev}`);
      allFound = false;
    }
  }

  // Clean up test user
  await pool.query('DELETE FROM public.app_users WHERE username = $1;', [testUsername]);
  cleanupUsername = null;
  console.log(`\nCleaned up ephemeral test user '${testUsername}'.`);

  const finalCountRes = await pool.query('SELECT COUNT(*) FROM public.system_audit_logs;');
  const finalCount = parseInt(finalCountRes.rows[0].count);
  console.log(`Final audit logs count: ${finalCount} (Added ${finalCount - initialCount} verified records)`);

  await pool.end();

  if (!allFound) {
    throw new Error('Some expected audit events were not found in system_audit_logs');
  }

  console.log('\n================================================================');
  console.log('AUDIT LOGGING VERIFICATION PASSED: All events logged without errors.');
  console.log('================================================================');
}

runAuditVerification().catch(async (err) => {
  console.error('\nVerification failed:', err);
  if (cleanupUsername) {
    await pool.query('DELETE FROM public.app_users WHERE username = $1;', [cleanupUsername]).catch(() => undefined);
  }
  await pool.end().catch(() => undefined);
  process.exit(1);
});
