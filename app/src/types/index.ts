export type AppRole =
  | 'system_developer'
  | 'dba_admin'
  | 'auditor'
  | 'application_user'
  | 'general_user';

export type DatabaseRole = 'dba_admin' | 'app_readwrite' | 'audit_readonly';

export interface AuthUser {
  user_id: string;
  username: string;
  full_name: string;
  role: AppRole;
  is_active: boolean;
}

export interface ManagedUser {
  user_id: string;
  username: string;
  full_name: string;
  role: AppRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  last_login: string | null;
}

export interface HealthStatus {
  status: 'HEALTHY' | 'DEGRADED' | 'DOWN';
  latency_ms: number;
  database: string;
  version: string;
  server_time: string;
  database_time: string;
  error?: string;
}

export interface SessionInfo {
  pid: number;
  usename: string;
  client_addr: string | null;
  application_name: string;
  state: string;
  backend_start: string;
  duration_ms: number;
  query: string;
}

export interface TableStorageInfo {
  table_name: string;
  estimated_rows: number;
  total_size: string;
  size_bytes: number;
}

export interface StorageStatus {
  total_db_size: string;
  total_db_bytes: number;
  tables: TableStorageInfo[];
}

export interface AuditLogEntry {
  audit_id: number;
  table_name: string;
  record_id: string | null;
  action_type: string;
  old_values: any;
  new_values: any;
  database_user: string;
  application_user: string | null;
  client_ip: string | null;
  query_text: string | null;
  timestamp: string;
  status: string;
}

export interface RbacTestResult {
  test: string;
  expected: string;
  actual: string;
  passed: boolean;
}

export interface RbacVerificationReport {
  timestamp: string;
  overall_status: 'PASSED' | 'FAILED';
  tests: RbacTestResult[];
}
