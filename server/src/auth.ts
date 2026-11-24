import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
import { appPool, adminPool } from './db';

// ------------------------------------------------------------------------------
// PASSWORD HASHING UTILITIES (Node.js native crypto scrypt)
// ------------------------------------------------------------------------------
export function hashPassword(password: string, customSalt?: string): { hash: string; salt: string } {
  const salt = customSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  try {
    const computedHash = crypto.scryptSync(password, salt, 64).toString('hex');
    const a = Buffer.from(computedHash, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function generateSecurePassword(length = 18): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*()-_=+';
  const bytes = crypto.randomBytes(length);
  let res = '';
  for (let i = 0; i < length; i++) {
    res += chars[bytes[i] % chars.length];
  }
  return res;
}

// ------------------------------------------------------------------------------
// APPLICATION USER INTERFACES
// ------------------------------------------------------------------------------
export type AppUserRole =
  | 'system_developer'
  | 'dba_admin'
  | 'auditor'
  | 'application_user'
  | 'general_user';

export interface AuthenticatedUser {
  user_id: string;
  username: string;
  full_name: string;
  role: AppUserRole;
  is_active: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  sessionId?: string;
}

// ------------------------------------------------------------------------------
// SESSION MANAGEMENT (Database-backed server-side sessions)
// ------------------------------------------------------------------------------
const INACTIVITY_TIMEOUT_SECONDS = 7200; // 2 hours

export async function createSession(
  userId: string,
  clientIp?: string,
  userAgent?: string
): Promise<{ sessionId: string; expiresAt: Date }> {
  const sessionId = crypto.randomBytes(32).toString('hex');

  const insertRes = await appPool.query(
    `INSERT INTO public.app_sessions (session_id, user_id, expires_at, last_activity, client_ip, user_agent)
     VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '24 hours', CURRENT_TIMESTAMP, $3, $4)
     RETURNING expires_at;`,
    [sessionId, userId, clientIp || null, userAgent || null]
  );

  const expiresAt = new Date(insertRes.rows[0].expires_at);
  return { sessionId, expiresAt };
}

export async function validateSession(sessionId: string): Promise<AuthenticatedUser | null> {
  if (!sessionId) return null;

  const result = await appPool.query(
    `SELECT s.session_id, s.expires_at,
            (s.expires_at > CURRENT_TIMESTAMP) AS not_expired,
            EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - s.last_activity))::int AS inactive_seconds,
            u.user_id, u.username, u.full_name, u.role, u.is_active
     FROM public.app_sessions s
     JOIN public.app_users u ON s.user_id = u.user_id
     WHERE s.session_id = $1;`,
    [sessionId]
  );

  if (result.rows.length === 0) return null;

  const row = result.rows[0];

  // 1. Check account active status
  if (!row.is_active) {
    await appPool.query(`DELETE FROM public.app_sessions WHERE session_id = $1;`, [sessionId]).catch(() => {});
    return null;
  }

  // 2. Check expiration (evaluated in DB to prevent clock skew)
  if (!row.not_expired) {
    await appPool.query(`DELETE FROM public.app_sessions WHERE session_id = $1;`, [sessionId]).catch(() => {});
    return null;
  }

  // 3. Check inactivity timeout (evaluated in DB to prevent clock skew)
  if (row.inactive_seconds > INACTIVITY_TIMEOUT_SECONDS) {
    await appPool.query(`DELETE FROM public.app_sessions WHERE session_id = $1;`, [sessionId]).catch(() => {});
    return null;
  }

  // 4. Update last_activity timestamp in DB
  appPool.query(
    `UPDATE public.app_sessions SET last_activity = CURRENT_TIMESTAMP WHERE session_id = $1;`,
    [sessionId]
  ).catch(() => {});

  return {
    user_id: row.user_id,
    username: row.username,
    full_name: row.full_name,
    role: row.role as AppUserRole,
    is_active: row.is_active
  };
}

export async function destroySession(sessionId: string): Promise<void> {
  if (!sessionId) return;
  await appPool.query(`DELETE FROM public.app_sessions WHERE session_id = $1;`, [sessionId]).catch(() => {});
}

// ------------------------------------------------------------------------------
// EXPRESS MIDDLEWARE FOR AUTH & RBAC
// ------------------------------------------------------------------------------
export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  let token: string | undefined;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else if (req.headers.cookie) {
    // Check sentinel_session cookie
    const cookies = req.headers.cookie.split(';').map(c => c.trim());
    const sessionCookie = cookies.find(c => c.startsWith('sentinel_session='));
    if (sessionCookie) {
      token = sessionCookie.split('=')[1];
    }
  }

  if (!token) {
    return res.status(401).json({
      error: 'Unauthorized: Authentication required to access this resource.',
      code: 'AUTH_REQUIRED'
    });
  }

  const user = await validateSession(token);
  if (!user) {
    return res.status(401).json({
      error: 'Unauthorized: Invalid or expired session.',
      code: 'SESSION_EXPIRED'
    });
  }

  req.user = user;
  req.sessionId = token;
  next();
}

export function requireRole(allowedRoles: AppUserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized: No active session.', code: 'AUTH_REQUIRED' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: Access denied. Your role '${req.user.role}' lacks permission for this action.`,
        code: 'FORBIDDEN'
      });
    }

    next();
  };
}

// ------------------------------------------------------------------------------
// AUDIT LOGGING HELPER
// ------------------------------------------------------------------------------
export async function logSecurityAudit(
  eventType: string,
  details: {
    username?: string;
    targetUser?: string;
    status: 'SUCCESS' | 'FAILED';
    clientIp?: string;
    metadata?: any;
  }
) {
  try {
    // Use the backend's privileged pool for audit writes. The application
    // database role intentionally has no direct INSERT privilege on this table.
    await adminPool.query(
      `INSERT INTO public.system_audit_logs (
        table_name,
        action_type,
        record_id,
        new_values,
        database_user,
        application_user,
        client_ip,
        query_text,
        status
      ) VALUES (
        'SECURITY_AUTH',
        $1,
        $2,
        $3::jsonb,
        session_user,
        $4,
        $5::inet,
        $6,
        $7
      );`,
      [
        eventType,
        details.targetUser || details.username || null,
        details.metadata ? JSON.stringify(details.metadata) : null,
        details.username || 'ANONYMOUS',
        details.clientIp || null,
        `Security Event: ${eventType} for ${details.username || 'unknown'}`,
        details.status
      ]
    );
  } catch (err: any) {
    console.error('[SecurityAudit] Failed to record audit log:', err.message);
  }
}

// ------------------------------------------------------------------------------
// INITIAL 5 ACCOUNTS SEEDING (Idempotent, Secure, Never overwrites)
// ------------------------------------------------------------------------------
export interface SeededAccount {
  username: string;
  role: AppUserRole;
  fullName: string;
  password?: string;
  alreadyExisted: boolean;
}

export async function seedInitialAccounts(): Promise<SeededAccount[]> {
  const initialDefs: Array<{ username: string; role: AppUserRole; fullName: string }> = [
    { username: 'sysdev', role: 'system_developer', fullName: 'Lead System Developer' },
    { username: 'dba_admin', role: 'dba_admin', fullName: 'Municipal Database Administrator' },
    { username: 'auditor', role: 'auditor', fullName: 'Municipal Compliance Auditor' },
    { username: 'app_user', role: 'application_user', fullName: 'Public Services Operations User' },
    { username: 'general_user', role: 'general_user', fullName: 'Municipal General Staff' }
  ];

  const results: SeededAccount[] = [];
  const credentialsForFile: Array<{ username: string; role: string; password: string; fullName: string }> = [];

  for (const def of initialDefs) {
    const existing = await adminPool.query(
      `SELECT user_id, username, role FROM public.app_users WHERE username = $1;`,
      [def.username]
    );

    if (existing.rows.length > 0) {
      results.push({
        username: def.username,
        role: def.role,
        fullName: def.fullName,
        alreadyExisted: true
      });
    } else {
      const generatedPassword = generateSecurePassword(18);
      const { hash, salt } = hashPassword(generatedPassword);

      await adminPool.query(
        `INSERT INTO public.app_users (username, password_hash, salt, full_name, role, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE);`,
        [def.username, hash, salt, def.fullName, def.role]
      );

      results.push({
        username: def.username,
        role: def.role,
        fullName: def.fullName,
        password: generatedPassword,
        alreadyExisted: false
      });

      credentialsForFile.push({
        username: def.username,
        role: def.role,
        fullName: def.fullName,
        password: generatedPassword
      });

      // Audit account creation
      await logSecurityAudit('ACCOUNT_CREATED', {
        username: 'SYSTEM_SEED',
        targetUser: def.username,
        status: 'SUCCESS',
        metadata: { role: def.role, initialSeed: true }
      });
    }
  }

  // If new credentials were generated, save to local ignored file
  if (credentialsForFile.length > 0) {
    const credsPath = path.join(__dirname, '../../INITIAL_CREDENTIALS.txt');
    let fileContent = '================================================================================\n';
    fileContent += 'PROJECT SENTINEL - INITIAL ROLE ACCOUNT CREDENTIALS (LOCAL DEVELOPER ONLY)\n';
    fileContent += 'CRITICAL: DO NOT COMMIT THIS FILE TO GIT. EXCLUDED VIA .gitignore.\n';
    fileContent += `Generated At: ${new Date().toISOString()}\n`;
    fileContent += '================================================================================\n\n';

    for (const c of credentialsForFile) {
      fileContent += `Role:        ${c.role}\n`;
      fileContent += `Name:        ${c.fullName}\n`;
      fileContent += `Username:    ${c.username}\n`;
      fileContent += `Password:    ${c.password}\n`;
      fileContent += '--------------------------------------------------------------------------------\n';
    }

    fs.writeFileSync(credsPath, fileContent, { mode: 0o600 });
    fs.chmodSync(credsPath, 0o600);
  }

  return results;
}
