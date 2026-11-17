import express, { Request, Response } from 'express';
import cors from 'cors';
import { pool, auditPool, executeAsRole } from './db';

const app = express();
const PORT = process.env.PORT || 3001;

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

// ------------------------------------------------------------------------------
// 1. HEALTH & TELEMETRY ENDPOINTS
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
      error: err.message
    });
  }
});

app.get('/api/telemetry/sessions', async (req: Request, res: Response) => {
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

app.get('/api/telemetry/queries', async (req: Request, res: Response) => {
  try {
    // Attempt to query pg_stat_statements if available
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
    // Graceful fallback if pg_stat_statements is not yet populated
    res.json({ queries: [], notice: 'pg_stat_statements not active or empty: ' + err.message });
  }
});

app.get('/api/telemetry/storage', async (req: Request, res: Response) => {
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
// 2. SCHEMA EXPLORER & DATA VIEWER
// ------------------------------------------------------------------------------
app.get('/api/schema/tables', async (req: Request, res: Response) => {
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

app.get('/api/data/:table', async (req: Request, res: Response) => {
  const table = req.params.table;
  if (!ALLOWED_TABLES.includes(table)) {
    return res.status(400).json({ error: `Table '${table}' is not in the authorized public catalog.` });
  }

  const limit = Math.min(Number(req.query.limit) || 25, 100);
  const offset = Number(req.query.offset) || 0;
  const search = req.query.search ? String(req.query.search).trim() : '';

  try {
    let countQuery = `SELECT count(*) FROM public.${table};`;
    let dataQuery = `SELECT * FROM public.${table} LIMIT $1 OFFSET $2;`;
    let params: any[] = [limit, offset];

    const queryPool = table === 'system_audit_logs' ? auditPool : pool;

    const [countRes, dataRes] = await Promise.all([
      queryPool.query(countQuery),
      queryPool.query(dataQuery, params)
    ]);

    res.json({
      table,
      total_records: Number(countRes.rows[0].count),
      limit,
      offset,
      data: dataRes.rows
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------------------------------------------------------------------
// 3. SQL RUNNER WITH AUDIT & ROLE CLASSIFICATION
// ------------------------------------------------------------------------------
app.post('/api/sql/execute', async (req: Request, res: Response) => {
  const { sql, role = 'dba_admin', applicationUser = 'DBA Administrator' } = req.body;

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ error: 'SQL statement is required.' });
  }

  const trimmedSql = sql.trim();
  const isDangerous = /^(drop|truncate|alter|delete\s+from\s+[a-z_]+\s*;?)$/i.test(trimmedSql);
  const isReadOnly = /^select\s+/i.test(trimmedSql);

  // Role Gate
  if (role === 'audit_readonly' && !isReadOnly) {
    return res.status(403).json({
      error: 'Permission Denied: Auditor role is restricted to read-only SELECT queries.'
    });
  }

  const start = Date.now();
  try {
    // Execute query as chosen database role
    const dbRes = await executeAsRole(role as any, trimmedSql);
    const duration = Date.now() - start;

    // Log to system audit trail
    await pool.query(`
      INSERT INTO public.system_audit_logs (table_name, action_type, query_text, application_user, database_user, status)
      VALUES ('SQL_RUNNER', 'DDL', $1, $2, $3, 'SUCCESS');
    `, [trimmedSql, applicationUser, role]).catch(() => {});

    res.json({
      success: true,
      execution_time_ms: duration,
      rowCount: dbRes.rowCount,
      rows: dbRes.rows
    });
  } catch (err: any) {
    // Log failed/denied attempt
    await pool.query(`
      INSERT INTO public.system_audit_logs (table_name, action_type, query_text, application_user, database_user, status)
      VALUES ('SQL_RUNNER', 'ACCESS_DENIED', $1, $2, $3, 'FAILED');
    `, [trimmedSql, applicationUser, role]).catch(() => {});

    res.status(400).json({
      success: false,
      code: err.code,
      error: err.message,
      detail: err.detail
    });
  }
});

// ------------------------------------------------------------------------------
// 4. LIVE DEFENSE RBAC ISOLATION TEST SUITE
// ------------------------------------------------------------------------------
app.post('/api/rbac/verify', async (req: Request, res: Response) => {
  console.log('[RBAC Verification] Executing live database role isolation tests...');
  const results: any[] = [];

  // Test 1: audit_readonly attempts INSERT (Must fail with 42501 permission denied)
  try {
    await executeAsRole('audit_readonly', `
      INSERT INTO public.citizens (first_name, last_name, philsys_id, date_of_birth, gender, civil_status, address_street, barangay, contact_number, email)
      VALUES ('Unauthorized', 'Auditor', 'PHL-TEST-999', '1990-01-01', 'MALE', 'SINGLE', '123 Fake St', 'Poblacion', '+639170000000', 'audit.unauth@mail.ph');
    `);
    results.push({
      test: 'audit_readonly INSERT test',
      expected: 'ERROR: 42501 permission denied',
      actual: 'INSERT SUCCEEDED (SECURITY FAILURE)',
      passed: false
    });
  } catch (err: any) {
    results.push({
      test: 'audit_readonly INSERT test',
      expected: 'ERROR: 42501 permission denied',
      actual: `Engine Code ${err.code}: ${err.message}`,
      passed: err.code === '42501' || err.message.includes('permission denied')
    });
  }

  // Test 2: app_readwrite attempts DROP TABLE (Must fail with 42501 must be owner/permission denied)
  try {
    await executeAsRole('app_readwrite', 'DROP TABLE public.complaints;');
    results.push({
      test: 'app_readwrite DROP TABLE test',
      expected: 'ERROR: 42501 must be owner / permission denied',
      actual: 'DROP SUCCEEDED (SECURITY FAILURE)',
      passed: false
    });
  } catch (err: any) {
    results.push({
      test: 'app_readwrite DROP TABLE test',
      expected: 'ERROR: 42501 must be owner / permission denied',
      actual: `Engine Code ${err.code}: ${err.message}`,
      passed: err.code === '42501' || err.message.includes('must be owner') || err.message.includes('permission denied')
    });
  }

  // Test 3: dba_admin executes administrative query (Must succeed)
  try {
    const adminRes = await executeAsRole('dba_admin', 'SELECT count(*) as total_citizens FROM public.citizens;');
    results.push({
      test: 'dba_admin administrative SELECT count(*)',
      expected: 'SUCCESS',
      actual: `Success: ${adminRes.rows[0].total_citizens} citizens verified`,
      passed: true
    });
  } catch (err: any) {
    results.push({
      test: 'dba_admin administrative query',
      expected: 'SUCCESS',
      actual: `Failed: ${err.message}`,
      passed: false
    });
  }

  res.json({
    timestamp: new Date().toISOString(),
    overall_status: results.every(r => r.passed) ? 'PASSED' : 'FAILED',
    tests: results
  });
});

// ------------------------------------------------------------------------------
// 5. AUDIT LOGS ENDPOINT
// ------------------------------------------------------------------------------
app.get('/api/audit/logs', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const result = await auditPool.query(`
      SELECT * FROM public.system_audit_logs
      ORDER BY timestamp DESC
      LIMIT $1;
    `, [limit]);
    res.json({ logs: result.rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`[Project Sentinel Server] Privileged DBA Proxy running on http://localhost:${PORT}`);
});
