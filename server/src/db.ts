
import { Pool } from 'pg';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'postgres',
  ssl: process.env.DB_SSL === 'true'
    ? { rejectUnauthorized: false }
    : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 8000
};

function createRolePool(role: string, passwordKey: string): Pool {
  const password = process.env[passwordKey];

  if (!password) {
    throw new Error(`Missing environment variable: ${passwordKey}`);
  }

  return new Pool({
    ...dbConfig,
    user: `${role}.rurwclxntkxwmwgaszkk`,
    password
  });
}

// Three independent PostgreSQL login connections.
export const adminPool = createRolePool(
  'dba_admin',
  'DB_PASS_ADMIN'
);

export const appPool = createRolePool(
  'app_readwrite',
  'DB_PASS_APPRW'
);

export const auditPool = createRolePool(
  'audit_readonly',
  'DB_PASS_AUDITRO'
);

// Default application connection uses least privilege.
export const pool = appPool;

export type DatabaseRole =
  | 'dba_admin'
  | 'app_readwrite'
  | 'audit_readonly';

const rolePools: Record<DatabaseRole, Pool> = {
  dba_admin: adminPool,
  app_readwrite: appPool,
  audit_readonly: auditPool
};

// Execute queries using the actual authenticated database account.
export async function executeAsRole<T>(
  roleName: DatabaseRole,
  queryText: string,
  params: any[] = []
): Promise<{ rows: any[]; rowCount: number | null }> {
  const selectedPool = rolePools[roleName];

  const result = await selectedPool.query(queryText, params);

  return {
    rows: result.rows,
    rowCount: result.rowCount
  };
}
