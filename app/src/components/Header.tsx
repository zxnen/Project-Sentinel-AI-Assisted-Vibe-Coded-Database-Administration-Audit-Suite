import React from 'react';
import { Database, Clock, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { HealthStatus } from '../types';
import { useRole } from '../context/RoleContext';

interface HeaderProps {
  title: string;
  health: HealthStatus | null;
  loading: boolean;
  onRefresh: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, health, loading, onRefresh }) => {
  const { currentAppRole, currentDbRole } = useRole();

  const isHealthy = health?.status === 'HEALTHY';

  return (
    <header className="h-16 px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between sticky top-0 z-10 transition-colors duration-200">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
          {title}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Municipal Public Services System (Quezon Province / Unisan Locale)
        </p>
      </div>

      <div className="flex items-center space-x-4">
        {/* Connection Health Indicator */}
        <div className={`flex items-center space-x-2 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
          isHealthy
            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
        }`}>
          {isHealthy ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
          )}
          <span>{health?.status || 'CONNECTING...'}</span>
          {health && (
            <span className="text-[11px] opacity-80 border-l border-emerald-300 dark:border-emerald-700 pl-2">
              {health.latency_ms} ms
            </span>
          )}
        </div>

        {/* Database & Role Badges */}
        <div className="hidden md:flex items-center space-x-2 text-xs">
          <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono">
            {health?.database || 'postgres'}
          </span>
          <span className="px-2.5 py-1 rounded bg-sentinel-100 dark:bg-sentinel-950/80 text-sentinel-700 dark:text-sentinel-300 border border-sentinel-200 dark:border-sentinel-800 font-medium">
            Role: {currentAppRole}
          </span>
        </div>

        {/* Refresh Action */}
        <button
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh Telemetry"
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-sentinel-600' : ''}`} />
        </button>
      </div>
    </header>
  );
};
