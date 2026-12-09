import express, { Request, Response } from 'express';
import cors from 'cors';
import { pool, auditPool, adminPool, executeAsRole, DatabaseRole } from './db';
import {
  requireAuth,
  requireRole,
  AuthRequest,
  createSession,
  destroySession,
  verifyPassword,
  hashPassword,
  generateSecurePassword,
  seedInitialAccounts,
  logSecurityAudit,
  AppUserRole
} from './auth';

const app = express();
const PORT = process.env.PORT || 3001;
const configuredProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
app.set(
  'trust proxy',
  Number.isInteger(configuredProxyHops) && configuredProxyHops > 0
    ? configuredProxyHops
    : false
);

app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());

// Approved table whitelist to strictly prevent SQL injection in data viewer
const ALLOWED_TABLES = [
  'departments', 'staff', 'citizens', 'businesses', 'business_permits',
  'complaints', 'service_requests', 'facilities', 'assets', 'system_audit_logs'
];

// Tables permitted for general users
const GENERAL_USER_ALLOWED_TABLES = ['departments', 'facilities', 'assets'];

// Non-DBA users are routed to views that mask personal and sensitive fields.
// The values are fixed identifiers, never request-controlled SQL fragments.
const MASKED_VIEW_BY_TABLE: Record<string, string> = {
  departments: 'v_departments_masked',
  staff: 'v_staff_masked',
  citizens: 'v_citizens_masked',
  businesses: 'v_businesses_masked',
  business_permits: 'v_business_permits_masked',
  complaints: 'v_complaints_masked',
  service_requests: 'v_service_requests_masked'
};

// Express only trusts X-Forwarded-For when TRUST_PROXY_HOPS is explicitly set.
function getClientIp(req: Request): string | undefined {
  return req.ip || req.socket.remoteAddress || undefined;
}

// ------------------------------------------------------------------------------
// 1. AUTHENTICATION ENDPOINTS
// ------------------------------------------------------------------------------

// POST /api/auth/login
app.post('/api/auth/login', async (req: Request, res: Response) => {
  const { username, password } = req.body;
  const clientIp = getClientIp(req);
  const userAgent = req.headers['user-agent'] || '';

  if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const cleanUsername = username.trim().toLowerCase();

  // Login rate limiting: max 5 failures per username per 15 minutes,
  // counted from the audit trail (survives serverless instance churn).
  try {
    const failRes = await adminPool.query(
      `SELECT count(*)::int AS failures FROM public.system_audit_logs
       WHERE table_name = 'SECURITY_AUTH' AND action_type = 'LOGIN_FAILURE'
         AND lower(application_user) = $1
         AND timestamp > now() - interval '15 minutes';`,
      [cleanUsername]
    );
    if (failRes.rows[0].failures >= 5) {
      return res.status(429).json({ error: 'Too many failed login attempts. Please try again in 15 minutes.' });
    }
  } catch { /* fail open on limiter error; auth itself remains enforced */ }

  try {
    const userRes = await pool.query(
      `SELECT user_id, username, password_hash, salt, full_name, role, is_active
       FROM public.app_users
       WHERE lower(username) = $1;`,
      [cleanUsername]
    );

    if (userRes.rows.length === 0) {
      // User not found - log audit event
      await logSecurityAudit('LOGIN_FAILURE', {
        username: cleanUsername,
        status: 'FAILED',
        clientIp,
        metadata: { reason: 'User not found' }
      });
      // Generic error message to prevent username enumeration
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const user = userRes.rows[0];

    // Check if account is active
    if (!user.is_active) {
      await logSecurityAudit('LOGIN_FAILURE', {
        username: user.username,
        status: 'FAILED',
        clientIp,
        metadata: { reason: 'Account disabled' }
      });
      return res.status(403).json({
        error: 'Account has been disabled. Please contact the System Developer.'
      });
    }

    // Verify password
    const passwordValid = verifyPassword(password, user.password_hash, user.salt);
    if (!passwordValid) {
      await logSecurityAudit('LOGIN_FAILURE', {
        username: user.username,
        status: 'FAILED',
        clientIp,
        metadata: { reason: 'Incorrect password' }
      });
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    // Password verified - create server session
    const { sessionId, expiresAt } = await createSession(user.user_id, clientIp, userAgent);

    // Update last login
    await pool.query(
      `UPDATE public.app_users SET last_login = CURRENT_TIMESTAMP WHERE user_id = $1;`,
      [user.user_id]
    ).catch(() => {});

    // Log successful login
    await logSecurityAudit('LOGIN_SUCCESS', {
      username: user.username,
      status: 'SUCCESS',
      clientIp,
      metadata: { role: user.role }
    });

    // Set cookie for browser clients
    res.cookie('sentinel_session', sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      expires: expiresAt
    });

    res.json({
      success: true,
      token: sessionId,
      expiresAt: expiresAt.toISOString(),
      user: {
        user_id: user.user_id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        is_active: user.is_active
      }
    });
  } catch (err: any) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'An error occurred during authentication.' });
  }
});

// GET /api/auth/me (Returns currently authenticated session user)
app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ user: req.user });
});

// POST /api/auth/logout
app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (req.sessionId) {
      await destroySession(req.sessionId);
    }

    if (req.user) {
      await logSecurityAudit('LOGOUT', {
        username: req.user.username,
        status: 'SUCCESS',
        clientIp: getClientIp(req)
      });
    }

    res.clearCookie('sentinel_session');
    res.json({ success: true, message: 'Logged out successfully.' });
  } catch (err: any) {
    console.error('Logout error:', err.message);
    res.status(500).json({ error: 'An error occurred during logout.' });
  }
});

// ------------------------------------------------------------------------------
// 2. ACCOUNT MANAGEMENT ENDPOINTS (Strictly for system_developer role)
// ------------------------------------------------------------------------------

// GET /api/admin/users
app.get('/api/admin/users', requireAuth, requireRole(['system_developer']), async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT user_id, username, full_name, role, is_active, created_at, updated_at, last_login
       FROM public.app_users
       ORDER BY created_at ASC;`
    );
    res.json({ users: result.rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/users (Create new developer-provisioned account)
app.post('/api/admin/users', requireAuth, requireRole(['system_developer']), async (req: AuthRequest, res: Response) => {
  const { username, full_name, role, password } = req.body;

  if (!username || !full_name || !role || !password) {
    return res.status(400).json({ error: 'All fields (username, full_name, role, password) are required.' });
  }

  const validRoles: AppUserRole[] = ['system_developer', 'dba_admin', 'auditor', 'application_user', 'general_user'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: `Invalid role. Allowed roles: ${validRoles.join(', ')}` });
  }

  const cleanUsername = username.trim().toLowerCase();
  if (cleanUsername.length < 3 || !/^[a-z0-9_-]+$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters (letters, numbers, _, -).' });
  }

  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  try {
    const existing = await pool.query(`SELECT user_id FROM public.app_users WHERE lower(username) = $1;`, [cleanUsername]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: `Username '${cleanUsername}' is already taken.` });
    }

    const { hash, salt } = hashPassword(password);

    const insertRes = await pool.query(
      `INSERT INTO public.app_users (username, password_hash, salt, full_name, role, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING user_id, username, full_name, role, is_active, created_at;`,
      [cleanUsername, hash, salt, full_name.trim(), role]
    );

    const newUser = insertRes.rows[0];

    await logSecurityAudit('ACCOUNT_CREATED', {
      username: req.user?.username,
      targetUser: cleanUsername,
      status: 'SUCCESS',
      clientIp: getClientIp(req),
      metadata: { role, createdBy: req.user?.username }
    });

    res.status(201).json({
      success: true,
      message: `Account '${cleanUsername}' successfully created with role '${role}'.`,
      user: newUser
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/admin/users/:id/status (Toggle user active status)
app.patch('/api/admin/users/:id/status', requireAuth, requireRole(['system_developer']), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { is_active } = req.body;

  if (typeof is_active !== 'boolean') {
    return res.status(400).json({ error: 'is_active boolean field is required.' });
  }

  // Prevent developer from disabling their own account
  if (req.user?.user_id === id && !is_active) {
    return res.status(400).json({ error: 'Cannot disable your own active administrator account.' });
  }

  try {
    const userRes = await pool.query(
      `UPDATE public.app_users
       SET is_active = $1, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $2
       RETURNING user_id, username, full_name, role, is_active;`,
      [is_active, id]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const updated = userRes.rows[0];

    // If account was disabled, invalidate all their active sessions
    if (!is_active) {
      await pool.query(`DELETE FROM public.app_sessions WHERE user_id = $1;`, [id]);
    }

    await logSecurityAudit('ACCOUNT_STATUS_CHANGED', {
      username: req.user?.username,
      targetUser: updated.username,
      status: 'SUCCESS',
      clientIp: getClientIp(req),
      metadata: { new_status: is_active ? 'ENABLED' : 'DISABLED' }
    });

    res.json({
      success: true,
      message: `User '${updated.username}' is now ${is_active ? 'active' : 'disabled'}.`,
      user: updated
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/users/:id/reset-password (Reset user password)
app.post('/api/admin/users/:id/reset-password', requireAuth, requireRole(['system_developer']), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { new_password } = req.body;

  if (!new_password || typeof new_password !== 'string' || new_password.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  try {
    const { hash, salt } = hashPassword(new_password);

    const userRes = await pool.query(
      `UPDATE public.app_users
       SET password_hash = $1, salt = $2, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $3
       RETURNING user_id, username;`,
      [hash, salt, id]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const targetUser = userRes.rows[0];

    // Invalidate old sessions for that user
    await pool.query(`DELETE FROM public.app_sessions WHERE user_id = $1;`, [id]);

    await logSecurityAudit('PASSWORD_RESET', {
      username: req.user?.username,
      targetUser: targetUser.username,
      status: 'SUCCESS',
      clientIp: getClientIp(req)
    });

    res.json({
      success: true,
      message: `Password for user '${targetUser.username}' has been securely reset.`
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------------------------------------------------------------------
// 3. HEALTH & TELEMETRY ENDPOINTS
// ------------------------------------------------------------------------------
app.get('/api/health', async (req: Request, res: Response) => {
  const start = Date.now();
  try {
    const dbRes = await pool.query('SELECT current_database() as db, version() as version, now() as db_time;');
    const latency = Date.now() - start;
    res.json({
      status: 'HEALTHY',
      latency_ms: latency,
      database: dbRes.rows[0].db,
      version: dbRes.rows[0].version,
      server_time: new Date().toISOString(),
      database_time: dbRes.rows[0].db_time
    });
  } catch (err: any) {
    res.status(503).json({
      status: 'DOWN',
      latency_ms: Date.now() - start,
      error: 'Database connection failed.'
    });
  }
});

// Active sessions: Restricted to dba_admin, auditor, system_developer
app.get('/api/telemetry/sessions', requireAuth, requireRole(['dba_admin', 'auditor', 'system_developer']), async (req: AuthRequest, res: Response) => {
  try {
    const query = `
      SELECT 
        pid,
        usename,
        client_addr,
        application_name,
        state,
        backend_start,
        COALESCE(EXTRACT(EPOCH FROM (now() - query_start)) * 1000, 0)::int AS duration_ms,
        query
      FROM pg_stat_activity
      WHERE datname = current_database()
      ORDER BY backend_start DESC;
    `;
    const result = await pool.query(query);
    res.json({ sessions: result.rows, count: result.rowCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Query statistics: Restricted to dba_admin and system_developer
app.get('/api/telemetry/queries', requireAuth, requireRole(['dba_admin', 'system_developer']), async (req: AuthRequest, res: Response) => {
  try {
    const query = `
      SELECT 
        query,
        calls,
        total_exec_time::numeric(10,2) AS total_time_ms,
        mean_exec_time::numeric(10,2) AS mean_time_ms,
        rows
      FROM pg_stat_statements
      ORDER BY mean_exec_time DESC
      LIMIT 15;
    `;
    const result = await pool.query(query);
    res.json({ queries: result.rows });
  } catch (err: any) {
    res.json({ queries: [], notice: 'pg_stat_statements not active or empty.' });
  }
});

// Storage telemetry: Accessible to all authenticated users
app.get('/api/telemetry/storage', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const sizeRes = await pool.query(`SELECT pg_size_pretty(pg_database_size(current_database())) as total_size, pg_database_size(current_database()) as size_bytes;`);
    
    const tableRes = await pool.query(`
      SELECT 
        c.relname AS table_name,
        c.reltuples::bigint AS estimated_rows,
        pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size,
        pg_total_relation_size(c.oid) AS size_bytes
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY pg_total_relation_size(c.oid) DESC;
    `);

    res.json({
      total_db_size: sizeRes.rows[0].total_size,
      total_db_bytes: sizeRes.rows[0].size_bytes,
      tables: tableRes.rows
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------------------------------------------------------------------
// 4. SCHEMA EXPLORER & DATA VIEWER
// ------------------------------------------------------------------------------
app.get('/api/schema/tables', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const query = `
      SELECT 
        t.table_name,
        json_agg(json_build_object(
          'column_name', c.column_name,
          'data_type', c.data_type,
          'is_nullable', c.is_nullable,
          'column_default', c.column_default
        ) ORDER BY c.ordinal_position) AS columns
      FROM information_schema.tables t
      JOIN information_schema.columns c 
        ON t.table_name = c.table_name AND t.table_schema = c.table_schema
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      GROUP BY t.table_name
      ORDER BY t.table_name;
    `;
    const result = await pool.query(query);
    res.json({ tables: result.rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/data/:table', requireAuth, async (req: AuthRequest, res: Response) => {
  const table = req.params.table;
  if (!ALLOWED_TABLES.includes(table)) {
    return res.status(400).json({ error: `Table '${table}' is not in the authorized public catalog.` });
  }

  const userRole = req.user?.role;
  const isDbaAdmin = userRole === 'dba_admin';

  if (table === 'system_audit_logs' &&
      (userRole === 'application_user' || userRole === 'general_user')) {
    return res.status(403).json({
      error: `Forbidden: Role '${userRole}' is not permitted to access audit logs.`,
      code: 'FORBIDDEN'
    });
  }

  if (userRole === 'general_user' && !GENERAL_USER_ALLOWED_TABLES.includes(table)) {
    return res.status(403).json({
      error: 'Forbidden: General users only have access to public facilities, assets, and masked department details.',
      code: 'FORBIDDEN'
    });
  }

  const requestedLimit = Number(req.query.limit);
  const requestedOffset = Number(req.query.offset);
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 100)
    : 25;
  const offset = Number.isInteger(requestedOffset) && requestedOffset >= 0
    ? requestedOffset
    : 0;

  // Only dba_admin receives raw base-table rows. All other roles use masked
  // views where a table contains personal or otherwise sensitive information.
  let queryPool = pool;
  let relation = table;

  if (table === 'system_audit_logs') {
    if (isDbaAdmin) {
      queryPool = adminPool;
      relation = 'system_audit_logs';
    } else {
      queryPool = auditPool;
      relation = 'v_system_audit_logs_masked';
    }
  } else if (isDbaAdmin) {
    queryPool = adminPool;
  } else if (MASKED_VIEW_BY_TABLE[table]) {
    relation = MASKED_VIEW_BY_TABLE[table];
  }

  const search = typeof req.query.search === 'string'
    ? req.query.search.trim().slice(0, 100)
    : '';

  try {
    // Column list comes from the catalog for the fixed, whitelisted relation
    // above — never from request input — and identifiers are quoted.
    const colRes = await queryPool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position;`,
      [relation]
    );
    const columns: string[] = colRes.rows.map((r: any) => r.column_name);
    const quoteIdent = (name: string) => '"' + name.replace(/"/g, '""') + '"';
    const orderBy = columns.length > 0 ? ` ORDER BY ${quoteIdent(columns[0])}` : '';

    let whereClause = '';
    const searchParams: any[] = [];
    if (search && columns.length > 0) {
      const escaped = search.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
      searchParams.push(`%${escaped}%`);
      whereClause = ' WHERE (' + columns
        .map(c => `${quoteIdent(c)}::text ILIKE $1 ESCAPE '\\'`)
        .join(' OR ') + ')';
    }
    const limitParam = searchParams.length + 1;
    const offsetParam = searchParams.length + 2;

    const countQuery = `SELECT count(*) FROM public.${relation}${whereClause};`;
    const dataQuery = `SELECT * FROM public.${relation}${whereClause}${orderBy} LIMIT $${limitParam} OFFSET $${offsetParam};`;
    const [countRes, dataRes] = await Promise.all([
      queryPool.query(countQuery, searchParams),
      queryPool.query(dataQuery, [...searchParams, limit, offset])
    ]);

    res.json({
      table,
      total_records: Number(countRes.rows[0].count),
      limit,
      offset,
      data: dataRes.rows,
      masked: !isDbaAdmin && (
        table === 'system_audit_logs' || Boolean(MASKED_VIEW_BY_TABLE[table])
      )
    });
  } catch (err: any) {
    console.error(`[DataViewer] Failed to read ${table}:`, err.message);
    res.status(500).json({ error: 'Unable to retrieve the requested table data.' });
  }
});

// ------------------------------------------------------------------------------
// 5. PRIVILEGED SQL RUNNER (Strictly for dba_admin)
// ------------------------------------------------------------------------------
app.post('/api/sql/execute', requireAuth, requireRole(['dba_admin']), async (req: AuthRequest, res: Response) => {
  const { sql } = req.body || {};
  const requestedRole: unknown = req.body?.role ?? 'dba_admin';
  const allowedDatabaseRoles: DatabaseRole[] = [
    'dba_admin',
    'app_readwrite',
    'audit_readonly'
  ];

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ error: 'SQL statement is required.' });
  }

  if (
    typeof requestedRole !== 'string' ||
    !allowedDatabaseRoles.includes(requestedRole as DatabaseRole)
  ) {
    return res.status(400).json({
      error: 'Invalid database role. Select dba_admin, app_readwrite, or audit_readonly.'
    });
  }

  const role = requestedRole as DatabaseRole;
  const trimmedSql = sql.trim();
  const start = Date.now();

  try {
    const dbRes = await executeAsRole(
      role,
      trimmedSql,
      [],
      req.user?.username
    );
    const duration = Date.now() - start;

    // The audit row is written through the privileged backend connection.
    // app_readwrite intentionally has no direct INSERT permission on this table.
    await adminPool.query(
      `INSERT INTO public.system_audit_logs (
         table_name, action_type, query_text, application_user, database_user, status
       )
       VALUES ('SQL_RUNNER', 'SQL_EXECUTION', $1, $2, $3, 'SUCCESS');`,
      [trimmedSql, req.user?.username || 'dba_admin', role]
    ).catch((auditError: any) => {
      console.error('[SQLRunner] Failed to record successful execution:', auditError.message);
    });

    res.json({
      success: true,
      execution_time_ms: duration,
      rowCount: dbRes.rowCount,
      rows: dbRes.rows
    });
  } catch (err: any) {
    await adminPool.query(
      `INSERT INTO public.system_audit_logs (
         table_name, action_type, query_text, application_user, database_user, status
       )
       VALUES ('SQL_RUNNER', 'SQL_EXECUTION_FAILED', $1, $2, $3, 'FAILED');`,
      [trimmedSql, req.user?.username || 'dba_admin', role]
    ).catch((auditError: any) => {
      console.error('[SQLRunner] Failed to record execution failure:', auditError.message);
    });

    res.status(400).json({
      success: false,
      code: err.code,
      error: err.message,
      detail: err.detail
    });
  }
});

// ------------------------------------------------------------------------------
// 6. RBAC ISOLATION TEST SUITE (Live Defense: dba_admin, system_developer, auditor)
// ------------------------------------------------------------------------------
app.post('/api/rbac/verify', requireAuth, requireRole(['dba_admin', 'system_developer', 'auditor']), async (req: AuthRequest, res: Response) => {
  try {
    // Read-only catalog checks replace the previous live INSERT and DROP TABLE
    // attempts. This endpoint never modifies data or schema objects.
    const permissionRes = await adminPool.query(`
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

    const p = permissionRes.rows[0];
    const tests = [
      {
        test: 'app_readwrite cannot read raw citizen PII',
        expected: 'Raw table SELECT denied; masked view SELECT allowed',
        actual: `raw SELECT=${p.app_raw_citizen_select}; masked view SELECT=${p.app_masked_citizen_select}`,
        passed: !p.app_raw_citizen_select && p.app_masked_citizen_select
      },
      {
        test: 'app_readwrite has limited operational write privileges',
        expected: 'INSERT and UPDATE allowed; DELETE and TRUNCATE denied',
        actual: `INSERT=${p.app_citizen_insert}; UPDATE=${p.app_citizen_update}; DELETE=${p.app_citizen_delete}; TRUNCATE=${p.app_citizen_truncate}`,
        passed: p.app_citizen_insert && p.app_citizen_update &&
          !p.app_citizen_delete && !p.app_citizen_truncate
      },
      {
        test: 'audit_readonly can access masked audit data only',
        expected: 'Masked audit view allowed; raw audit, citizen INSERT, and app_users SELECT denied',
        actual: `masked logs=${p.audit_masked_log_select}; raw logs=${p.audit_raw_log_select}; citizen INSERT=${p.audit_citizen_insert}; app_users SELECT=${p.audit_app_users_select}`,
        passed: p.audit_masked_log_select && !p.audit_raw_log_select &&
          !p.audit_citizen_insert && !p.audit_app_users_select
      },
      {
        test: 'app_readwrite cannot create schema objects or own operational tables',
        expected: 'Schema CREATE denied; complaints owned by dba_admin',
        actual: `schema CREATE=${p.app_schema_create}; dba_admin membership=${p.app_is_dba_member}; complaints owned by dba_admin=${p.complaints_owned_by_dba}`,
        passed: !p.app_schema_create && !p.app_is_dba_member && p.complaints_owned_by_dba
      },
      {
        test: 'dba_admin retains raw citizen access',
        expected: 'Raw table SELECT allowed',
        actual: `raw SELECT=${p.dba_raw_citizen_select}`,
        passed: p.dba_raw_citizen_select
      }
    ];

    res.json({
      timestamp: new Date().toISOString(),
      overall_status: tests.every(test => test.passed) ? 'PASSED' : 'FAILED',
      verification_method: 'Read-only PostgreSQL privilege catalog checks. No test INSERT, UPDATE, DELETE, DROP, or TRUNCATE statements are executed.',
      tests
    });
  } catch (err: any) {
    console.error('[RBAC Verification] Read-only privilege inspection failed:', err.message);
    res.status(500).json({
      error: 'Unable to inspect database privileges. Confirm the audit and masking SQL migrations have been applied.'
    });
  }
});

// ------------------------------------------------------------------------------
// 7. AUDIT LOGS ENDPOINT (dba_admin, auditor, system_developer)
// ------------------------------------------------------------------------------
app.get('/api/audit/logs', requireAuth, requireRole(['dba_admin', 'auditor', 'system_developer']), async (req: AuthRequest, res: Response) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 200)
      : 50;
    const isDbaAdmin = req.user?.role === 'dba_admin';
    const queryPool = isDbaAdmin ? adminPool : auditPool;
    const auditRelation = isDbaAdmin
      ? 'system_audit_logs'
      : 'v_system_audit_logs_masked';

    const result = await queryPool.query(
      `SELECT * FROM public.${auditRelation}
       ORDER BY timestamp DESC
       LIMIT $1;`,
      [limit]
    );
    res.json({ logs: result.rows, masked: !isDbaAdmin });
  } catch (err: any) {
    console.error('[AuditLogs] Failed to retrieve audit events:', err.message);
    res.status(500).json({ error: 'Unable to retrieve audit logs.' });
  }
});

// ------------------------------------------------------------------------------
// 8. BACKUP & RESTORE (Phase 2: dba_admin, auditor, system_developer)
// ------------------------------------------------------------------------------
// Backup history is recorded in public.backup_runs by the backup script
// (backups/backup_routine.sh) and restore CLI (backups/restore.sh). This API
// only reads that history and runs restore-readiness checks; it never claims
// to run pg_dump inside a serverless function, and it never restores over
// production. A real restore targets a scratch database via the CLI.
app.get('/api/backup/runs', requireAuth, requireRole(['dba_admin', 'auditor', 'system_developer']), async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT backup_id, run_type, status, started_at, finished_at,
              duration_ms, size_bytes, sha256, file_name, target_db,
              triggered_by, notes
       FROM public.backup_runs
       ORDER BY started_at DESC
       LIMIT 50;`
    );
    const runs = result.rows;
    const lastFull = runs.find(r => r.run_type === 'FULL' && r.status === 'SUCCESS') || null;
    const lastRestoreTest = runs.find(r => r.run_type === 'RESTORE_TEST') || null;
    res.json({
      runs,
      summary: {
        total_runs: runs.length,
        successful: runs.filter(r => r.status === 'SUCCESS').length,
        failed: runs.filter(r => r.status === 'FAILED').length,
        last_full_backup: lastFull,
        last_restore_test: lastRestoreTest
      }
    });
  } catch (err: any) {
    console.error('[Backup] Failed to read backup history:', err.message);
    res.status(500).json({ error: 'Unable to retrieve backup history. Confirm sql/07_backup_runs.sql has been applied.' });
  }
});

// POST /api/backup/verify-restore — real readiness checks, recorded as a
// RESTORE_TEST row. This verifies the database a restore would land in is
// intact and hardened; it does not perform or fake a restore.
app.post('/api/backup/verify-restore', requireAuth, requireRole(['dba_admin', 'system_developer']), async (req: AuthRequest, res: Response) => {
  const started = Date.now();
  try {
    const coreTables = [
      'departments', 'staff', 'citizens', 'businesses', 'business_permits',
      'complaints', 'service_requests', 'facilities', 'assets', 'system_audit_logs'
    ];
    const countsRes = await adminPool.query(
      coreTables.map(t => `SELECT '${t}' AS table_name, count(*)::bigint AS rows FROM public.${t}`).join(' UNION ALL ')
    );
    const tableCounts: Record<string, number> = {};
    for (const row of countsRes.rows) tableCounts[row.table_name] = Number(row.rows);

    const checksRes = await adminPool.query(`
      SELECT
        (SELECT count(*) FROM pg_class
          WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
            AND relrowsecurity) AS rls_enabled_tables,
        (SELECT count(*) FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND NOT t.tgisinternal
            AND t.tgname ILIKE '%audit%') AS audit_triggers,
        (SELECT count(*) FROM pg_indexes
          WHERE schemaname = 'public' AND indexname LIKE 'idx_%') AS phase2_indexes,
        has_table_privilege('anon', 'public.citizens', 'SELECT') AS anon_citizens_select,
        has_table_privilege('anon', 'public.backup_runs', 'SELECT') AS anon_backup_select;
    `);
    const c = checksRes.rows[0];
    const checks = [
      {
        name: 'Core tables populated',
        expected: 'All 10 core tables present with rows',
        actual: coreTables.map(t => `${t}=${tableCounts[t] ?? 0}`).join(', '),
        passed: coreTables.every(t => (tableCounts[t] ?? 0) > 0)
      },
      {
        name: 'Row-level security enabled',
        expected: 'RLS enabled on public tables (>= 12)',
        actual: `rls_enabled_tables=${c.rls_enabled_tables}`,
        passed: Number(c.rls_enabled_tables) >= 12
      },
      {
        name: 'Audit triggers installed',
        expected: 'Phase 2 audit triggers present (>= 9)',
        actual: `audit_triggers=${c.audit_triggers}`,
        passed: Number(c.audit_triggers) >= 9
      },
      {
        name: 'Performance indexes installed',
        expected: 'Phase 2 idx_* indexes present (>= 6)',
        actual: `phase2_indexes=${c.phase2_indexes}`,
        passed: Number(c.phase2_indexes) >= 6
      },
      {
        name: 'Anonymous access denied',
        expected: 'anon cannot SELECT citizens or backup_runs',
        actual: `anon citizens=${c.anon_citizens_select}; anon backup_runs=${c.anon_backup_select}`,
        passed: !c.anon_citizens_select && !c.anon_backup_select
      }
    ];
    const allPassed = checks.every(ch => ch.passed);
    const durationMs = Date.now() - started;
    const notes = 'Restore-readiness verification (no restore performed): ' +
      checks.map(ch => `${ch.name}=${ch.passed ? 'PASS' : 'FAIL'}`).join('; ');

    const insertRes = await pool.query(
      `INSERT INTO public.backup_runs
         (run_type, status, finished_at, duration_ms, target_db, triggered_by, notes)
       VALUES ('RESTORE_TEST', $1, now(), $2, $3, $4, $5)
       RETURNING backup_id, run_type, status, started_at, finished_at,
                 duration_ms, target_db, triggered_by, notes;`,
      [allPassed ? 'SUCCESS' : 'FAILED', durationMs,
       'production-readiness-check', req.user?.username || 'unknown', notes]
    );

    res.json({
      success: allPassed,
      duration_ms: durationMs,
      table_counts: tableCounts,
      checks,
      run: insertRes.rows[0]
    });
  } catch (err: any) {
    console.error('[Backup] Restore-readiness verification failed:', err.message);
    res.status(500).json({ error: 'Restore-readiness verification failed. Confirm sql/07_backup_runs.sql has been applied.' });
  }
});

// ------------------------------------------------------------------------------
// START SERVER & SEED INITIAL ACCOUNTS
// ------------------------------------------------------------------------------
if (!process.env.VERCEL) {
  app.listen(PORT, async () => {
  console.log(`[Project Sentinel Server] Privileged DBA Proxy running on http://localhost:${PORT}`);
  try {
    await seedInitialAccounts();
    console.log('[Project Sentinel Server] Verified 5 initial role accounts.');
  } catch (err: any) {
    console.error('[Project Sentinel Server] Initial account seed verification error:', err.message);
  }
});
}

export default app;
