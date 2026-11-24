import React, { useState } from 'react';
import { Play, AlertTriangle, Shield, CheckCircle, Clock, FileCode, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DatabaseRole } from '../types';

interface SqlRunnerViewProps {
  apiUrl: string;
}

export const SqlRunnerView: React.FC<SqlRunnerViewProps> = ({ apiUrl }) => {
  const { user, authFetch } = useAuth();
  const [dbRole, setDbRole] = useState<DatabaseRole>('dba_admin');
  const [sql, setSql] = useState(`-- Select 10 active citizens in Unisan\nSELECT citizen_id, first_name, last_name, barangay, contact_number, is_registered_voter\nFROM public.citizens\nLIMIT 10;`);
  const [executing, setExecuting] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState<any | null>(null);

  const isDbaAdmin = user?.role === 'dba_admin';

  const presets = [
    { label: 'Citizens by Barangay (Masked)', query: 'SELECT barangay, count(*) as residents\nFROM public.v_citizens_masked\nGROUP BY barangay\nORDER BY residents DESC;' },
    { label: 'Active Business Permits (Masked)', query: 'SELECT bp.permit_number, b.business_name, bp.fee_amount, bp.permit_status\nFROM public.v_business_permits_masked bp\nJOIN public.v_businesses_masked b ON bp.business_id = b.business_id\nWHERE bp.permit_status = \'APPROVED\'\nLIMIT 10;' },
    { label: 'Unresolved Complaints (Masked)', query: 'SELECT complaint_ticket, category, priority, status, description\nFROM public.v_complaints_masked\nWHERE status != \'RESOLVED\'\nORDER BY incident_date DESC\nLIMIT 10;' },
    { label: 'Core Table Row Count Check', query: 'SELECT * FROM verify_core_table_counts();' },
    { label: 'Zero Orphan FK Integrity Check', query: 'SELECT * FROM check_zero_orphan_records();' }
  ];

  const isDangerous = /^(drop|truncate|alter|delete\s+from\s+[a-z_]+\s*;?)/i.test(sql.trim());

  const handleExecute = async () => {
    if (!isDbaAdmin) {
      setError({ error: 'Access Denied: SQL Runner execution is restricted to dba_admin.' });
      return;
    }

    setExecuting(true);
    setResult(null);
    setError(null);

    try {
      const res = await authFetch(`${apiUrl}/api/sql/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sql,
          role: dbRole,
          applicationUser: user?.username || 'unknown'
        })
      });

      const json = await res.json();
      if (res.ok) {
        setResult(json);
      } else {
        setError(json);
      }
    } catch (err: any) {
      setError({ error: 'Failed to connect to backend server: ' + err.message });
    } finally {
      setExecuting(false);
    }
  };

  const columns = result?.rows && result.rows.length > 0 ? Object.keys(result.rows[0]) : [];

  return (
    <div className="space-y-4">
      {/* Role Notice Banner if not DBA */}
      {!isDbaAdmin && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center space-x-3 text-xs text-amber-800 dark:text-amber-200">
          <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0" />
          <div>
            <strong className="font-semibold">Least-Privilege Enforcement: Execution Restricted</strong>
            <p className="mt-0.5 text-amber-700 dark:text-amber-300">
              Your authenticated role is <code className="font-mono font-bold">{user?.role}</code>. Direct interactive SQL execution is strictly reserved for the <code className="font-mono">dba_admin</code> role to prevent unauthorized DDL and DML operations.
            </p>
          </div>
        </div>
      )}

      {/* Controls & Role Selector Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5">
            <Shield className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
            <span className="text-xs font-semibold uppercase text-slate-500">Database Role:</span>
          </div>
          <select
            value={dbRole}
            onChange={(e) => setDbRole(e.target.value as DatabaseRole)}
            disabled={!isDbaAdmin}
            className="text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sentinel-500 disabled:opacity-50"
          >
            <option value="dba_admin">dba_admin (Admin & DDL)</option>
            <option value="app_readwrite">app_readwrite (DML + masked views)</option>
            <option value="audit_readonly">audit_readonly (masked audit SELECT)</option>
          </select>
        </div>

        <div className="flex items-center space-x-2">
          {presets.map((p, idx) => (
            <button
              key={idx}
              onClick={() => setSql(p.query)}
              className="text-[11px] px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dangerous Query Alert Banner */}
      {isDangerous && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 flex items-center space-x-3 text-xs text-rose-800 dark:text-rose-300">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
          <div>
            <strong className="font-semibold">Guardrail Warning: Destructive / DDL Operation Detected!</strong>
            <p className="mt-0.5 text-rose-700 dark:text-rose-400">
              This statement contains <code className="font-mono font-bold">DROP, ALTER, or TRUNCATE</code>. Only <code className="font-mono">dba_admin</code> can execute this. Application users and auditors will be rejected by engine RBAC.
            </p>
          </div>
        </div>
      )}

      {/* Code Editor Box */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="bg-slate-100 dark:bg-slate-800/80 px-4 py-2 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
          <span className="text-xs font-mono font-medium text-slate-600 dark:text-slate-300 flex items-center space-x-1.5">
            <FileCode className="w-3.5 h-3.5 text-sentinel-500" />
            <span>SQL Command Window</span>
          </span>
          <button
            onClick={handleExecute}
            disabled={executing || !sql.trim() || !isDbaAdmin}
            className="flex items-center space-x-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-sentinel-600 hover:bg-sentinel-700 text-white shadow-sm transition-all disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 fill-current ${executing ? 'animate-spin' : ''}`} />
            <span>{executing ? 'Executing...' : 'Run Query'}</span>
          </button>
        </div>

        <textarea
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          rows={7}
          spellCheck={false}
          className="w-full p-4 font-mono text-xs bg-slate-50/50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none resize-y selection:bg-sentinel-500 selection:text-white"
        />
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          Each submission runs in a managed transaction. Do not include BEGIN, COMMIT, or ROLLBACK statements. Use transaction-safe SQL; commands such as VACUUM and CREATE INDEX CONCURRENTLY require a separate controlled DBA session.
        </div>
      </div>

      {/* Execution Results View */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1 font-mono">
          <div className="font-bold flex items-center space-x-1.5 text-rose-900 dark:text-rose-100">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>PostgreSQL Engine Rejection:</span>
          </div>
          {error.code && <p>Error Code: <strong className="text-rose-600 dark:text-rose-400">{error.code}</strong></p>}
          <p className="mt-1 font-sans">{error.error || error.message}</p>
          {error.detail && <p className="text-[11px] text-slate-500">Detail: {error.detail}</p>}
        </div>
      )}

      {result && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm space-y-2">
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-200 font-medium">
            <div className="flex items-center space-x-2">
              <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Query Executed Successfully</span>
            </div>
            <div className="flex items-center space-x-4 text-[11px] font-mono">
              <span>{result.rowCount !== null ? `${result.rowCount} row(s) returned` : 'DDL executed'}</span>
              <span>Duration: {result.execution_time_ms} ms</span>
            </div>
          </div>

          {columns.length > 0 && (
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase tracking-wider font-semibold">
                  <tr>
                    {columns.map(col => (
                      <th key={col} className="py-2.5 px-4 font-mono text-[11px]">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {result.rows.map((row: any, idx: number) => (
                    <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                      {columns.map(col => (
                        <td key={col} className="py-2 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {row[col] === null ? <span className="text-slate-400 italic font-mono text-[10px]">NULL</span> : String(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
