import path from 'path';
import dotenv from 'dotenv';
import { Pool } from 'pg';

dotenv.config({ path: path.join(__dirname, '../.env') });

if (process.env.RUN_MUTATING_INTEGRATION_TESTS !== 'true' ||
    process.env.TEST_DATABASE_ISOLATED !== 'true') {
  throw new Error(
    'This integration suite creates, disables, and deletes a test account. Set RUN_MUTATING_INTEGRATION_TESTS=true and TEST_DATABASE_ISOLATED=true only when the API is connected to a disposable test database.'
  );
}

const accountDefinitions = [
  { key: 'sysdev', role: 'system_developer', username: process.env.TEST_SYSDEV_USERNAME || 'sysdev', password: process.env.TEST_SYSDEV_PASSWORD },
  { key: 'dba_admin', role: 'dba_admin', username: process.env.TEST_DBA_ADMIN_USERNAME || 'dba_admin', password: process.env.TEST_DBA_ADMIN_PASSWORD },
  { key: 'auditor', role: 'auditor', username: process.env.TEST_AUDITOR_USERNAME || 'auditor', password: process.env.TEST_AUDITOR_PASSWORD },
  { key: 'app_user', role: 'application_user', username: process.env.TEST_APP_USER_USERNAME || 'app_user', password: process.env.TEST_APP_USER_PASSWORD },
  { key: 'general_user', role: 'general_user', username: process.env.TEST_GENERAL_USER_USERNAME || 'general_user', password: process.env.TEST_GENERAL_USER_PASSWORD }
];

const missingCredentials = accountDefinitions
  .filter(account => !account.password)
  .map(account => `TEST_${account.key.toUpperCase()}_PASSWORD`);

if (missingCredentials.length > 0) {
  throw new Error(`Missing private test credentials: ${missingCredentials.join(', ')}`);
}

const accounts: Record<string, { role: string; user: string; pass: string }> =
  Object.fromEntries(accountDefinitions.map(account => [
    account.key,
    { role: account.role, user: account.username, pass: account.password as string }
  ]));

console.log('Loaded test account usernames:', Object.values(accounts).map(account => account.user));

const API_BASE = process.env.TEST_API_BASE || 'http://localhost:3001/api';
const cleanupPool = new Pool({
  host: process.env.TEST_DB_HOST || process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT || process.env.DB_PORT || 5432),
  database: process.env.TEST_DB_NAME || process.env.DB_NAME || 'postgres',
  user: process.env.TEST_DB_USER || process.env.DB_USER || 'postgres',
  password: process.env.TEST_DB_PASSWORD || process.env.DB_PASSWORD,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false
});

let cleanupUsername: string | null = null;

async function runTests() {
  console.log('================================================================');
  console.log('PROJECT SENTINEL: Phase 8 Security & RBAC Verification Suite');
  console.log('================================================================\n');

  let passedCount = 0;
  let failedCount = 0;

  function assert(title: string, condition: boolean, detail: string) {
    if (condition) {
      console.log(`  ✓ [PASS] ${title}`);
      passedCount++;
    } else {
      console.error(`  ✗ [FAIL] ${title} - Detail: ${detail}`);
      failedCount++;
    }
  }

  // 1. Unauthenticated Request Test
  console.log('[TEST GROUP 1] Unauthenticated Route Protection');
  const unauthRes = await fetch(`${API_BASE}/auth/me`);
  assert(
    'Unauthenticated GET /api/auth/me returns 401',
    unauthRes.status === 401,
    `Status was ${unauthRes.status}`
  );

  const unauthDataRes = await fetch(`${API_BASE}/data/citizens`);
  assert(
    'Unauthenticated GET /api/data/citizens returns 401',
    unauthDataRes.status === 401,
    `Status was ${unauthDataRes.status}`
  );

  const unauthSqlRes = await fetch(`${API_BASE}/sql/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql: 'SELECT 1;' })
  });
  assert(
    'Unauthenticated POST /api/sql/execute returns 401',
    unauthSqlRes.status === 401,
    `Status was ${unauthSqlRes.status}`
  );

  // 2. Invalid Login Rejection Test
  console.log('\n[TEST GROUP 2] Invalid Credentials Rejection');
  const badLoginRes = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sysdev', password: 'IncorrectPassword999!' })
  });
  assert(
    'Incorrect password rejected with 401',
    badLoginRes.status === 401,
    `Status was ${badLoginRes.status}`
  );

  const unknownUserRes = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'non_existent_user_99', password: 'SomePassword123!' })
  });
  assert(
    'Unknown username rejected with 401 generic message',
    unknownUserRes.status === 401,
    `Status was ${unknownUserRes.status}`
  );

  // 3. Valid Login for all 5 roles
  console.log('\n[TEST GROUP 3] Valid Login & Session Creation (All 5 Roles)');
  const tokens: Record<string, string> = {};

  for (const [username, info] of Object.entries(accounts)) {
    const loginRes = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: info.user, password: info.pass })
    });
    const loginData = await loginRes.json();
    assert(
      `Login for '${username}' (${info.role}) succeeds with 200`,
      loginRes.status === 200 && Boolean(loginData.token),
      `Status: ${loginRes.status}, Error: ${loginData.error || 'none'}`
    );
    if (loginData.token) {
      tokens[username] = loginData.token;
    }
  }

  // 4. Session Validation
  console.log('\n[TEST GROUP 4] Authenticated Identity Verification');
  for (const [username, token] of Object.entries(tokens)) {
    const meRes = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const meData = await meRes.json();
    assert(
      `GET /api/auth/me returns correct user and role for '${username}'`,
      meRes.status === 200 && meData.user?.role === accounts[username].role,
      `Returned role: ${meData.user?.role}, expected: ${accounts[username].role}`
    );
  }

  // 5. Backend RBAC Permission Enforcement
  console.log('\n[TEST GROUP 5] Role-Based Access Control (RBAC) Enforcement');

  // 5a. General user tests
  const genToken = tokens['general_user'];
  const genAuditRes = await fetch(`${API_BASE}/audit/logs`, {
    headers: { Authorization: `Bearer ${genToken}` }
  });
  assert(
    'General User forbidden from /api/audit/logs (403)',
    genAuditRes.status === 403,
    `Status: ${genAuditRes.status}`
  );

  const genSessRes = await fetch(`${API_BASE}/telemetry/sessions`, {
    headers: { Authorization: `Bearer ${genToken}` }
  });
  assert(
    'General User forbidden from /api/telemetry/sessions (403)',
    genSessRes.status === 403,
    `Status: ${genSessRes.status}`
  );

  const genRestrictedData = await fetch(`${API_BASE}/data/citizens`, {
    headers: { Authorization: `Bearer ${genToken}` }
  });
  assert(
    'General User forbidden from sensitive citizens table (403)',
    genRestrictedData.status === 403,
    `Status: ${genRestrictedData.status}`
  );

  const genAllowedData = await fetch(`${API_BASE}/data/facilities`, {
    headers: { Authorization: `Bearer ${genToken}` }
  });
  assert(
    'General User permitted to view public facilities table (200)',
    genAllowedData.status === 200,
    `Status: ${genAllowedData.status}`
  );

  // 5b. Application user tests
  const appToken = tokens['app_user'];
  const appSqlRes = await fetch(`${API_BASE}/sql/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${appToken}` },
    body: JSON.stringify({ sql: 'SELECT 1;' })
  });
  assert(
    'Application User forbidden from privileged /api/sql/execute (403)',
    appSqlRes.status === 403,
    `Status: ${appSqlRes.status}`
  );

  const appAuditRes = await fetch(`${API_BASE}/audit/logs`, {
    headers: { Authorization: `Bearer ${appToken}` }
  });
  assert(
    'Application User forbidden from /api/audit/logs (403)',
    appAuditRes.status === 403,
    `Status: ${appAuditRes.status}`
  );

  const appCitizenData = await fetch(`${API_BASE}/data/citizens`, {
    headers: { Authorization: `Bearer ${appToken}` }
  });
  assert(
    'Application User permitted to view operational citizens records (200)',
    appCitizenData.status === 200,
    `Status: ${appCitizenData.status}`
  );

  // 5c. Auditor tests (Read-only)
  const auditToken = tokens['auditor'];
  const auditLogsRes = await fetch(`${API_BASE}/audit/logs`, {
    headers: { Authorization: `Bearer ${auditToken}` }
  });
  assert(
    'Auditor permitted to read /api/audit/logs (200)',
    auditLogsRes.status === 200,
    `Status: ${auditLogsRes.status}`
  );

  const auditSqlRes = await fetch(`${API_BASE}/sql/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auditToken}` },
    body: JSON.stringify({ sql: 'SELECT count(*) FROM citizens;' })
  });
  assert(
    'Auditor forbidden from /api/sql/execute (read-only enforcement: 403)',
    auditSqlRes.status === 403,
    `Status: ${auditSqlRes.status}`
  );

  const auditAdminRes = await fetch(`${API_BASE}/admin/users`, {
    headers: { Authorization: `Bearer ${auditToken}` }
  });
  assert(
    'Auditor forbidden from developer /api/admin/users (403)',
    auditAdminRes.status === 403,
    `Status: ${auditAdminRes.status}`
  );

  // 5d. DBA Admin tests
  const dbaToken = tokens['dba_admin'];
  const dbaSqlRes = await fetch(`${API_BASE}/sql/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dbaToken}` },
    body: JSON.stringify({ sql: 'SELECT current_database(), count(*) FROM public.citizens;' })
  });
  const dbaSqlData = await dbaSqlRes.json();
  assert(
    'DBA Admin permitted to execute SQL query on /api/sql/execute (200)',
    dbaSqlRes.status === 200 && dbaSqlData.success === true,
    `Status: ${dbaSqlRes.status}, Error: ${dbaSqlData.error || 'none'}`
  );

  const dbaAdminRes = await fetch(`${API_BASE}/admin/users`, {
    headers: { Authorization: `Bearer ${dbaToken}` }
  });
  assert(
    'DBA Admin forbidden from developer account administration /api/admin/users (403)',
    dbaAdminRes.status === 403,
    `Status: ${dbaAdminRes.status}`
  );

  // 5e. System Developer tests (Account Management)
  const devToken = tokens['sysdev'];
  const devUsersRes = await fetch(`${API_BASE}/admin/users`, {
    headers: { Authorization: `Bearer ${devToken}` }
  });
  const devUsersData = await devUsersRes.json();
  assert(
    'System Developer permitted to access /api/admin/users (200)',
    devUsersRes.status === 200 && Array.isArray(devUsersData.users),
    `Status: ${devUsersRes.status}, User count: ${devUsersData.users?.length}`
  );

  // Create new account as system developer
  const testNewUser = `test_staff_${Date.now()}`;
  cleanupUsername = testNewUser;
  const createRes = await fetch(`${API_BASE}/admin/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({
      username: testNewUser,
      full_name: 'Test Temporary Officer',
      role: 'application_user',
      password: 'TemporaryPassword123!'
    })
  });
  const createData = await createRes.json();
  assert(
    'System Developer can provision new account through /api/admin/users (201)',
    createRes.status === 201 && createData.success === true,
    `Status: ${createRes.status}, Error: ${createData.error || 'none'}`
  );

  // Disable account
  if (createData.user?.user_id) {
    const newUserId = createData.user.user_id;
    const disableRes = await fetch(`${API_BASE}/admin/users/${newUserId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ is_active: false })
    });
    assert(
      'System Developer can disable account (200)',
      disableRes.status === 200,
      `Status: ${disableRes.status}`
    );

    // Verify disabled account cannot log in
    const disabledLogin = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testNewUser, password: 'TemporaryPassword123!' })
    });
    assert(
      'Disabled account login is rejected with 403',
      disabledLogin.status === 403,
      `Status: ${disabledLogin.status}`
    );
  }

  // Remove the temporary account so repeated test runs do not accumulate records.
  if (cleanupUsername) {
    await cleanupPool.query('DELETE FROM public.app_users WHERE username = $1;', [cleanupUsername]);
    cleanupUsername = null;
  }

  // 6. Logout and Session Invalidation
  console.log('\n[TEST GROUP 6] Logout & Session Invalidation');
  const logoutRes = await fetch(`${API_BASE}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${genToken}` }
  });
  assert(
    'POST /api/auth/logout succeeds (200)',
    logoutRes.status === 200,
    `Status: ${logoutRes.status}`
  );

  const postLogoutMe = await fetch(`${API_BASE}/auth/me`, {
    headers: { Authorization: `Bearer ${genToken}` }
  });
  assert(
    'Invalidated session rejected on subsequent request (401)',
    postLogoutMe.status === 401,
    `Status was ${postLogoutMe.status}`
  );

  // Invalidate the remaining sessions created by this integration run.
  for (const [username, token] of Object.entries(tokens)) {
    if (username === 'general_user') continue;
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    }).catch(() => undefined);
  }

  console.log('\n================================================================');
  console.log(`VERIFICATION COMPLETE: ${passedCount} passed, ${failedCount} failed.`);
  console.log('================================================================');

  await cleanupPool.end();

  if (failedCount > 0) {
    process.exit(1);
  }
}

runTests().catch(async err => {
  console.error('Test execution failed:', err);
  if (cleanupUsername) {
    await cleanupPool.query('DELETE FROM public.app_users WHERE username = $1;', [cleanupUsername]).catch(() => undefined);
  }
  await cleanupPool.end().catch(() => undefined);
  process.exit(1);
});
