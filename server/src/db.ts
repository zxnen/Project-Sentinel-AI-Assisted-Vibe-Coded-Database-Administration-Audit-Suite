import { Pool, PoolClient } from 'pg';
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
export const adminPool = createRolePool('dba_admin', 'DB_PASS_ADMIN');
export const appPool = createRolePool('app_readwrite', 'DB_PASS_APPRW');
export const auditPool = createRolePool('audit_readonly', 'DB_PASS_AUDITRO');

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

/**
 * Removes SQL strings, quoted identifiers, and comments before checking
 * whether the submitted script contains transaction-control statements.
 * This prevents a SQL Runner command from committing or rolling back the
 * backend's transaction-local application identity prematurely.
 */
function stripSqlLiteralsAndComments(sql: string): string {
  let output = '';
  let i = 0;

  while (i < sql.length) {
    const current = sql[i];
    const next = sql[i + 1];

    if (current === '-' && next === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') i++;
      output += ' ';
      continue;
    }

    if (current === '/' && next === '*') {
      i += 2;
      let depth = 1;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      output += ' ';
      continue;
    }

    if (current === "'") {
      const isEscapeString = i > 0 && /[eE]/.test(sql[i - 1]) &&
        (i < 2 || !/[A-Za-z0-9_$]/.test(sql[i - 2]));
      i++;
      while (i < sql.length) {
        if (isEscapeString && sql[i] === '\\') {
          i += 2;
        } else if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      output += ' ';
      continue;
    }

    if (current === '"') {
      i++;
      while (i < sql.length) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          i += 2;
        } else if (sql[i] === '"') {
          i++;
          break;
        } else {
          i++;
        }
      }
      output += ' ';
      continue;
    }

    if (current === '$') {
      const delimiter = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0];
      if (delimiter) {
        const closingIndex = sql.indexOf(delimiter, i + delimiter.length);
        i = closingIndex === -1 ? sql.length : closingIndex + delimiter.length;
        output += ' ';
        continue;
      }
    }

    output += current;
    i++;
  }

  return output;
}

function assertTransactionControlIsNotSubmitted(sql: string): void {
  const visibleSql = stripSqlLiteralsAndComments(sql);
  const transactionControl = /(?:^|;)\s*(?:BEGIN\b|START\s+TRANSACTION\b|COMMIT\b|END\b|ROLLBACK\b|ABORT\b|SAVEPOINT\b|RELEASE\b|PREPARE\s+TRANSACTION\b)/i;

  if (transactionControl.test(visibleSql)) {
    const error = new Error(
      'Explicit transaction-control statements are not allowed in SQL Runner. Each submission runs in a managed transaction.'
    ) as Error & { code?: string };
    error.code = 'TRANSACTION_CONTROL_NOT_ALLOWED';
    throw error;
  }
}

/**
 * Executes work in a single transaction and attaches the authenticated
 * application username as a transaction-local PostgreSQL setting.
 * The setting automatically disappears at COMMIT/ROLLBACK and cannot leak
 * to the next user of the pooled connection.
 */
export async function withRoleTransaction<T>(
  roleName: DatabaseRole,
  applicationUser: string | undefined,
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!Object.prototype.hasOwnProperty.call(rolePools, roleName)) {
    throw new Error('Unsupported database role.');
  }

  const selectedPool = rolePools[roleName];
  const client = await selectedPool.connect();
  let transactionOpen = false;

  try {
    await client.query('BEGIN');
    transactionOpen = true;

    if (applicationUser) {
      await client.query(
        `SELECT pg_catalog.set_config('app.current_user', $1, TRUE);`,
        [applicationUser]
      );
    }

    const result = await operation(client);
    await client.query('COMMIT');
    transactionOpen = false;
    return result;
  } catch (error) {
    if (transactionOpen) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw error;
  } finally {
    client.release();
  }
}

// Execute SQL using the selected database account and a transaction-local
// application identity. SQL Runner is intended for transaction-safe scripts.
export async function executeAsRole(
  roleName: DatabaseRole,
  queryText: string,
  params: any[] = [],
  applicationUser?: string
): Promise<{ rows: any[]; rowCount: number | null }> {
  if (!queryText || typeof queryText !== 'string' || !queryText.trim()) {
    throw new Error('SQL statement is required.');
  }

  assertTransactionControlIsNotSubmitted(queryText);

  return withRoleTransaction(roleName, applicationUser, async (client) => {
    const rawResult: any = await client.query(queryText, params);
    const result = Array.isArray(rawResult)
      ? rawResult[rawResult.length - 1]
      : rawResult;

    return {
      rows: result?.rows || [],
      rowCount: result?.rowCount ?? null
    };
  });
}
