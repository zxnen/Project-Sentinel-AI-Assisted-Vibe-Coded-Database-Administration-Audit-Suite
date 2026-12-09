import React from 'react';
import { Activity, Clock, Terminal, Shield, RefreshCw } from 'lucide-react';
import { SessionInfo } from '../types';

interface SessionsViewProps {
  sessions: SessionInfo[];
  loading: boolean;
  onRefresh: () => void;
}

export const SessionsView: React.FC<SessionsViewProps> = ({ sessions, loading, onRefresh }) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Active Database Sessions & Process Monitor
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time backend telemetry from PostgreSQL <code className="font-mono">pg_stat_activity</code>.
          </p>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Sessions</span>
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-3 px-4">PID</th>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Client Address</th>
                <th className="py-3 px-4">State</th>
                <th className="py-3 px-4">Duration</th>
                <th className="py-3 px-4">Current Query</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                    No active sessions found.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => {
                  const sessionState = s.state ?? 'unknown';
                  const isIdle = sessionState.toLowerCase().includes('idle');
                  return (
                    <tr key={s.pid} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 font-mono transition-colors">
                      <td className="py-3 px-4 font-semibold text-sentinel-600 dark:text-sentinel-400">
                        {s.pid}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-sans">
                        {s.usename}
                      </td>
                      <td className="py-3 px-4 text-slate-500">
                        {s.client_addr || 'local unix socket'}
                      </td>
                      <td className="py-3 px-4 font-sans">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          isIdle 
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400' 
                            : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 animate-pulse'
                        }`}>
                          {sessionState}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500">
                        {s.duration_ms} ms
                      </td>
                      <td className="py-3 px-4 max-w-md truncate text-slate-600 dark:text-slate-400" title={s.query}>
                        {s.query || '<idle>'}
                      </td>
                    </tr>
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
