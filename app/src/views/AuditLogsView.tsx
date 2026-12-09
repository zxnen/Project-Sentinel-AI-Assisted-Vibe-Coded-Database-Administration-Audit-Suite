import React, { useState, useEffect } from 'react';
import { FileText, Search, RefreshCw, Eye, ShieldAlert, AlertTriangle } from 'lucide-react';
import { AuditLogEntry } from '../types';
import { useAuth } from '../context/AuthContext';

interface AuditLogsViewProps {
  apiUrl: string;
}

export const AuditLogsView: React.FC<AuditLogsViewProps> = ({ apiUrl }) => {
  const { user, authFetch } = useAuth();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`${apiUrl}/api/audit/logs?limit=50`);
      const json = await res.json();
      if (res.ok && json.logs) {
        setLogs(json.logs);
      } else {
        setError(json.error || 'Failed to fetch audit logs');
      }
    } catch (err: any) {
      setError('Connection failed: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const filteredLogs = logs.filter(l => 
    l.table_name.toLowerCase().includes(search.toLowerCase()) ||
    l.action_type.toLowerCase().includes(search.toLowerCase()) ||
    (l.query_text && l.query_text.toLowerCase().includes(search.toLowerCase())) ||
    (l.application_user && l.application_user.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-4">
      {/* Search and Action Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            System Audit Trail & Security Timeline
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Immutable audit logging captured via PostgreSQL triggers and DBA proxy events.
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Filter audit logs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-sentinel-500 w-56 text-slate-800 dark:text-slate-200"
            />
          </div>

          <button
            onClick={fetchLogs}
            disabled={loading}
            className="flex items-center space-x-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-mono">
          <p className="font-bold flex items-center space-x-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>Audit Query Failed:</span>
          </p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      {/* Logs Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold sticky top-0 z-10 backdrop-blur-sm">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target Table</th>
                <th className="py-3 px-4">App User</th>
                <th className="py-3 px-4">DB User</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Event Details / Query</th>
                <th className="py-3 px-4 text-center">Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 font-sans text-xs">
                    <div className="inline-block animate-spin w-5 h-5 border-2 border-sentinel-600 border-t-transparent rounded-full mb-2"></div>
                    <p>Loading audit records...</p>
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 italic font-sans text-xs">
                    No audit records match the current filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const isDenied = log.action_type === 'ACCESS_DENIED' || log.status === 'FAILED';
                  const isExpanded = expandedId === log.audit_id;

                  return (
                    <React.Fragment key={log.audit_id}>
                      <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-sans whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            isDenied
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                              : log.action_type === 'INSERT'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : log.action_type === 'DDL'
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-sentinel-100 text-sentinel-700 dark:bg-sentinel-950 dark:text-sentinel-300'
                          }`}>
                            {log.action_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                          {log.table_name}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-sans">
                          {log.application_user || 'System'}
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          {log.database_user}
                        </td>
                        <td className="py-3 px-4 font-sans">
                          <span className={`text-[10px] font-bold ${
                            log.status === 'SUCCESS' ? 'text-emerald-600' : 'text-rose-600'
                          }`}>
                            {log.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 max-w-xs truncate text-slate-600 dark:text-slate-400 font-sans">
                          {log.query_text || log.record_id || '--'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {(log.new_values || log.old_values) && (
                            <button
                              onClick={() => setExpandedId(isExpanded ? null : log.audit_id)}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                              title="Toggle payload view"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/80 dark:bg-slate-800/80">
                          <td colSpan={8} className="p-4 text-xs font-mono">
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <span className="text-[10px] font-bold text-slate-500 uppercase">Old Values:</span>
                                <pre className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 overflow-x-auto mt-1">
                                  {JSON.stringify(log.old_values, null, 2) || 'null'}
                                </pre>
                              </div>
                              <div>
                                <span className="text-[10px] font-bold text-slate-500 uppercase">New Values:</span>
                                <pre className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 overflow-x-auto mt-1">
                                  {JSON.stringify(log.new_values, null, 2) || 'null'}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
