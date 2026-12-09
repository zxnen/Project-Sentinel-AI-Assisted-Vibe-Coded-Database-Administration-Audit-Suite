import React from 'react';
import { RefreshCw, AlertCircle, CheckCircle2, LogOut, User } from 'lucide-react';
import { HealthStatus } from '../types';
import { useAuth } from '../context/AuthContext';

interface HeaderProps {
  title: string;
  health: HealthStatus | null;
  loading: boolean;
  onRefresh: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, health, loading, onRefresh }) => {
  const { user, logout } = useAuth();
  const isHealthy = health?.status === 'HEALTHY';

  const formatRoleLabel = (r?: string) => {
    switch (r) {
      case 'system_developer': return 'Developer';
      case 'dba_admin': return 'DBA Admin';
      case 'auditor': return 'Auditor';
      case 'application_user': return 'App User';
      case 'general_user': return 'General User';
      default: return r || 'Authenticated';
    }
  };

  return (
    <header className="h-16 px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between sticky top-0 z-10 transition-colors duration-200">
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
          {title}
        </h2>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Municipal Public Services System (Quezon Province / Unisan Locale)
        </p>
      </div>

      <div className="flex items-center space-x-3">
        {/* Connection Health Indicator */}
        <div className={`flex items-center space-x-1.5 px-3 py-1 rounded-full border text-xs font-medium transition-colors ${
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
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono">
            {health?.database || 'postgres'}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-sentinel-100 dark:bg-sentinel-950/80 text-sentinel-700 dark:text-sentinel-300 border border-sentinel-200 dark:border-sentinel-800 font-semibold flex items-center space-x-1">
            <User className="w-3 h-3" />
            <span>{formatRoleLabel(user?.role)}</span>
          </span>
        </div>

        {/* Refresh Action */}
        <button
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh Telemetry"
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all disabled:opacity-50"
          title="Refresh telemetry"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-sentinel-600' : ''}`} />
        </button>

        {/* Header Sign Out Action */}
        <button
          onClick={logout}
          aria-label="Sign Out"
          className="p-2 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
          title="Sign Out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
