import React, { useState, useEffect } from 'react';
import {
  HardDrive, History, ShieldCheck, CheckCircle2, XCircle,
  AlertTriangle, Play, RefreshCw, Clock, Database, Terminal
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface BackupRestoreViewProps {
  apiUrl: string;
}

interface BackupRun {
  backup_id: string;
  run_type: 'FULL' | 'DIFFERENTIAL' | 'INCREMENTAL' | 'RESTORE_TEST';
  status: 'RUNNING' | 'SUCCESS' | 'FAILED';
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  size_bytes: number | string | null;
  sha256: string | null;
  file_name: string | null;
  target_db: string | null;
  triggered_by: string | null;
  notes: string | null;
}

interface BackupSummary {
  total_runs: number;
  successful: number;
  failed: number;
  last_full_backup: BackupRun | null;
  last_restore_test: BackupRun | null;
}

interface ReadinessCheck {
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
}

const formatBytes = (bytes: number | string | null): string => {
  if (bytes === null || bytes === undefined) return '—';
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} kB`;
  return `${n} B`;
};

const formatDuration = (ms: number | null): string => {
  if (ms === null || ms === undefined) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms} ms`;
};

const formatWhen = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleString() : '—';

export const BackupRestoreView: React.FC<BackupRestoreViewProps> = ({ apiUrl }) => {
  const { user, authFetch } = useAuth();
  const [runs, setRuns] = useState<BackupRun[]>([]);
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [checks, setChecks] = useState<ReadinessCheck[] | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const canVerify = user?.role === 'dba_admin' || user?.role === 'system_developer';

  const fetchRuns = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`${apiUrl}/api/backup/runs`);
      const json = await res.json();
      if (res.ok) {
        setRuns(json.runs || []);
        setSummary(json.summary || null);
      } else {
        setError(json.error || 'Failed to fetch backup history');
      }
    } catch (err: any) {
      setError('Connection error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRuns();
  }, []);

  const runVerify = async () => {
    setVerifying(true);
    setVerifyError(null);
    setChecks(null);
    try {
      const res = await authFetch(`${apiUrl}/api/backup/verify-restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const json = await res.json();
      if (res.ok) {
        setChecks(json.checks || []);
        await fetchRuns();
      } else {
        setVerifyError(json.error || 'Restore-readiness verification failed');
      }
    } catch (err: any) {
      setVerifyError('Connection error: ' + err.message);
    } finally {
      setVerifying(false);
    }
  };

  const lastFull = summary?.last_full_backup || null;
  const lastRestore = summary?.last_restore_test || null;

  const statusBadge = (status: BackupRun['status']) => (
    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
      status === 'SUCCESS'
        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
        : status === 'FAILED'
        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
        : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    }`}>
      {status}
    </span>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sentinel-100 dark:bg-sentinel-950 text-sentinel-700 dark:text-sentinel-300 border border-sentinel-200 dark:border-sentinel-800">
                Phase 2 — Resilience
              </span>
              <span className="text-xs text-slate-400">COMP 018 Database Administration</span>
            </div>
            <h3 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              Backup &amp; Restore
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Backup history is recorded in <code className="font-mono">public.backup_runs</code> by
              the backup routine and restore CLI. This page reads that history and verifies
              restore readiness against the live database — it does not run pg_dump in the
              browser or restore over production.
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={fetchRuns}
              disabled={loading}
              className="flex items-center space-x-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canVerify && (
              <button
                onClick={runVerify}
                disabled={verifying}
                className="flex items-center justify-center space-x-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-sm transition-all disabled:opacity-50 whitespace-nowrap"
              >
                <Play className={`w-4 h-4 fill-current ${verifying ? 'animate-spin' : ''}`} />
                <span>{verifying ? 'Verifying...' : 'Verify Restore Readiness'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-mono">
          <p className="font-bold flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Backup History Error:</span>
          </p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      {verifyError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-mono">
          <p className="font-bold flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Verification Error:</span>
          </p>
          <p className="mt-1">{verifyError}</p>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Last Full Backup</span>
            <HardDrive className="w-4 h-4 text-sentinel-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : lastFull ? formatBytes(lastFull.size_bytes) : 'None recorded'}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {loading ? 'Loading backup history...' : lastFull
              ? `${formatWhen(lastFull.finished_at || lastFull.started_at)} · ${formatDuration(lastFull.duration_ms)}`
              : 'Run backups/backup_routine.sh to record one'}
          </p>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Last Restore Test</span>
            <History className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline space-x-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {loading ? '—' : lastRestore ? formatDuration(lastRestore.duration_ms) : 'None recorded'}
            </span>
            {!loading && lastRestore && statusBadge(lastRestore.status)}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {loading ? 'Loading backup history...' : lastRestore
              ? `${formatWhen(lastRestore.finished_at || lastRestore.started_at)} · Drill A target: under 3:00`
              : 'No restore test recorded yet'}
          </p>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Backup Policy</span>
            <Clock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
            Daily full + differential / incremental
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            SHA-256 checksum + pg_restore --list verification per run. PITR/WAL archiving
            documented in backups/restore_test.md.
          </p>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Recorded Runs</span>
            <Database className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : summary ? summary.total_runs : 0}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {loading ? 'Loading backup history...' : summary
              ? `${summary.successful} successful · ${summary.failed} failed`
              : 'No summary available'}
          </p>
        </div>
      </div>

      {/* Readiness Checks */}
      {checks && (
        <div className="space-y-4">
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Restore-Readiness Checks</span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              checks.every(c => c.passed)
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
            }`}>
              {checks.every(c => c.passed) ? 'READY' : 'ATTENTION NEEDED'}
            </span>
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {checks.map((c, idx) => (
              <div
                key={idx}
                className={`p-5 rounded-xl border bg-white dark:bg-slate-900 shadow-sm ${
                  c.passed
                    ? 'border-emerald-200 dark:border-emerald-800/80'
                    : 'border-rose-200 dark:border-rose-800/80'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">{c.name}</span>
                  {c.passed
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    : <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
                </div>
                <div className="mt-3 p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono space-y-1.5">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Expected:</span>
                    <span className="text-slate-700 dark:text-slate-300">{c.expected}</span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-slate-400 block text-[10px] uppercase">Actual:</span>
                    <span className={`break-all ${c.passed ? 'text-emerald-700 dark:text-emerald-300 font-semibold' : 'text-rose-700 dark:text-rose-300 font-semibold'}`}>
                      {c.actual}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* History Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">Backup &amp; Restore History</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Every recorded run from <code className="font-mono">public.backup_runs</code>, newest first.
          </p>
        </div>
        <div className="overflow-x-auto max-h-[480px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4">Started</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Duration</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Triggered By</th>
                <th className="py-3 px-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <div className="inline-block animate-spin w-5 h-5 border-2 border-sentinel-600 border-t-transparent rounded-full mb-2"></div>
                    <p>Loading backup history...</p>
                  </td>
                </tr>
              ) : runs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 italic">
                    No backup runs recorded yet. Run backups/backup_routine.sh, or verify restore readiness above.
                  </td>
                </tr>
              ) : (
                runs.map(run => (
                  <tr key={run.backup_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatWhen(run.started_at)}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {run.run_type}
                    </td>
                    <td className="py-2.5 px-4">{statusBadge(run.status)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatDuration(run.duration_ms)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatBytes(run.size_bytes)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {run.target_db || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      {run.triggered_by || '—'}
                    </td>
                    <td className="py-2.5 px-4 max-w-xs text-slate-500 dark:text-slate-400">
                      {run.notes || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Options + Phase 2 Evidence */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-2">
            <Terminal className="w-4 h-4 text-sentinel-500" />
            <span>Restore Options</span>
          </h4>
          <ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
            <li>
              <strong className="text-slate-800 dark:text-slate-200">Restore drill (safe):</strong>{' '}
              run <code className="font-mono">backups/restore.sh</code> into a fresh scratch
              database and verify row counts. Never restore over production from the UI.
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">Drill A target:</strong>{' '}
              full restore verified in under 3:00. Recorded drill: 88 MB dump in 37 s,
              restore into a fresh database in 81 s with counts verified.
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">Point-in-time recovery:</strong>{' '}
              WAL archiving / PITR procedure is documented in{' '}
              <code className="font-mono">backups/restore_test.md</code>; the logical dump path
              above is the exercised one.
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">Verify first:</strong>{' '}
              use “Verify Restore Readiness” to confirm core tables, RLS, audit triggers,
              indexes, and anonymous-access denial before any restore.
            </li>
          </ul>
        </div>

        <div className="p-6 rounded-xl bg-sentinel-50 dark:bg-sentinel-950/40 border border-sentinel-200 dark:border-sentinel-800 shadow-sm">
          <h4 className="text-sm font-bold text-sentinel-900 dark:text-sentinel-200 flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
            <span>Phase 2 Evidence</span>
          </h4>
          <ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
            <li>Query optimization: permit queue cost −93.64%, complaints queue cost −97.74% (100k-row tests, composite/covering indexes).</li>
            <li>Compliance: 6 masking views, SHA-256 hashing of sensitive identifiers, raw PII denied to app/auditor roles.</li>
            <li>Accountability: 27 audit trigger entries recording who changed what, with concurrency tests.</li>
            <li>Hardening: anonymous/authenticated access revoked, row-level security enabled on 12/12 tables.</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
