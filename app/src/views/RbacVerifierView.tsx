import React, { useState } from 'react';
import { ShieldCheck, ShieldAlert, CheckCircle2, XCircle, AlertTriangle, Play, Lock, Info } from 'lucide-react';
import { RbacVerificationReport } from '../types';

interface RbacVerifierViewProps {
  apiUrl: string;
}

export const RbacVerifierView: React.FC<RbacVerifierViewProps> = ({ apiUrl }) => {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<RbacVerificationReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runVerification = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/rbac/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      setReport(data);
    } catch (err: any) {
      setError('Failed to reach verification endpoint: ' + err.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Defense Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sentinel-100 dark:bg-sentinel-950 text-sentinel-700 dark:text-sentinel-300 border border-sentinel-200 dark:border-sentinel-800">
                Phase 1 Live Defense Checkpoint
              </span>
              <span className="text-xs text-slate-400">Instructor: Ryan P. Villalon</span>
            </div>
            <h3 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              Database-Level Role-Based Access Control (RBAC) Verification
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Demonstrates actual PostgreSQL engine privilege enforcement. Unlike client-side UI simulation, these tests execute against real PostgreSQL roles (<code className="font-mono">dba_admin</code>, <code className="font-mono">app_readwrite</code>, <code className="font-mono">audit_readonly</code>) to assert genuine <code className="font-mono">42501 permission denied</code> rejections.
            </p>
          </div>

          <button
            onClick={runVerification}
            disabled={running}
            className="flex items-center justify-center space-x-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-sm transition-all disabled:opacity-50 whitespace-nowrap"
          >
            <Play className={`w-4 h-4 fill-current ${running ? 'animate-spin' : ''}`} />
            <span>{running ? 'Executing Live Assertion...' : 'Execute RBAC Isolation Tests'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-mono">
          <p className="font-bold flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Test Suite Connection Error:</span>
          </p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      {/* Test Execution Results Cards */}
      {report && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-2">
              <span>Engine Assertion Results</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                report.overall_status === 'PASSED'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
              }`}>
                {report.overall_status}
              </span>
            </h4>
            <span className="text-xs text-slate-400 font-mono">
              Executed at {new Date(report.timestamp).toLocaleTimeString()}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {report.tests.map((t, idx) => (
              <div 
                key={idx}
                className={`p-5 rounded-xl border bg-white dark:bg-slate-900 shadow-sm flex flex-col justify-between ${
                  t.passed
                    ? 'border-emerald-200 dark:border-emerald-800/80'
                    : 'border-rose-200 dark:border-rose-800/80'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
                      Test {idx + 1}
                    </span>
                    {t.passed ? (
                      <span className="flex items-center space-x-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>ASSERTION PASSED</span>
                      </span>
                    ) : (
                      <span className="flex items-center space-x-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        <XCircle className="w-4 h-4" />
                        <span>FAILED</span>
                      </span>
                    )}
                  </div>

                  <h5 className="mt-2 text-xs font-semibold text-slate-900 dark:text-white">
                    {t.test}
                  </h5>

                  <div className="mt-3 p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono space-y-1.5">
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase">Expected:</span>
                      <span className="text-slate-700 dark:text-slate-300">{t.expected}</span>
                    </div>
                    <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60">
                      <span className="text-slate-400 block text-[10px] uppercase">Actual PostgreSQL Engine Output:</span>
                      <span className={t.passed ? 'text-emerald-700 dark:text-emerald-300 font-semibold' : 'text-rose-700 dark:text-rose-300 font-semibold'}>
                        {t.actual}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                  {idx === 0 && 'Verifies read-only account cannot insert citizen data.'}
                  {idx === 1 && 'Verifies application account cannot drop municipal tables.'}
                  {idx === 2 && 'Verifies DBA administrator retains authorized schema access.'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Educational & Architectural Comparison Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-2">
          <Info className="w-4 h-4 text-sentinel-500" />
          <span>Application-Level RBAC vs. Database-Level Privileges</span>
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          A core academic distinction: UI visibility or JWT role claims do not equate to database security.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase tracking-wider font-semibold border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-2.5 px-4">Security Layer</th>
                <th className="py-2.5 px-4">Mechanism</th>
                <th className="py-2.5 px-4">Enforcement Point</th>
                <th className="py-2.5 px-4">Failure Manifestation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                  Application Roles (JWT)
                </td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                  Supabase Auth JWT tokens, UI route guards, PostgREST RLS
                </td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                  Client browser and API Gateway
                </td>
                <td className="py-3 px-4 font-mono text-[11px] text-sentinel-600 dark:text-sentinel-400">
                  HTTP 403 Forbidden / Empty Rows
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                  Database Roles (Engine RBAC)
                </td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                  PostgreSQL <code className="font-mono">GRANT / REVOKE</code>, table permissions, ownership
                </td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                  PostgreSQL Kernel Query Dispatcher
                </td>
                <td className="py-3 px-4 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                  SQL Error 42501 (permission denied)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
