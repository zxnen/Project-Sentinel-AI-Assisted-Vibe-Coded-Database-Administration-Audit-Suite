import React from 'react';
import { 
  Activity, 
  Database, 
  Terminal, 
  ShieldCheck, 
  FileText, 
  Users, 
  LayoutDashboard,
  Moon,
  Sun,
  LogOut,
  UserCheck,
  HardDrive
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { AppRole } from '../types';

interface SidebarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, setCurrentTab }) => {
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();

  // Role-based navigation rules
  const userRole: AppRole = user?.role || 'general_user';

  const allNavItems = [
    { 
      id: 'overview', 
      label: 'DBA Overview', 
      icon: LayoutDashboard,
      roles: ['system_developer', 'dba_admin', 'auditor', 'application_user', 'general_user']
    },
    { 
      id: 'users', 
      label: 'User Management', 
      icon: Users,
      badge: 'ADMIN',
      roles: ['system_developer']
    },
    { 
      id: 'sessions', 
      label: 'Active Sessions', 
      icon: Activity,
      roles: ['system_developer', 'dba_admin', 'auditor']
    },
    { 
      id: 'data-viewer', 
      label: 'Data Viewer', 
      icon: Database,
      roles: ['system_developer', 'dba_admin', 'auditor', 'application_user', 'general_user']
    },
    { 
      id: 'sql-runner', 
      label: 'SQL Runner', 
      icon: Terminal,
      badge: 'PRIVILEGED',
      roles: ['dba_admin']
    },
    { 
      id: 'rbac-verifier', 
      label: 'RBAC Verifier', 
      icon: ShieldCheck, 
      badge: 'DEFENSE',
      roles: ['system_developer', 'dba_admin', 'auditor']
    },
    {
      id: 'audit-logs',
      label: 'Audit Trail',
      icon: FileText,
      roles: ['system_developer', 'dba_admin', 'auditor']
    },
    {
      id: 'backup-restore',
      label: 'Backup & Restore',
      icon: HardDrive,
      badge: 'PHASE 2',
      roles: ['system_developer', 'dba_admin', 'auditor']
    },
  ];

  const visibleNavItems = allNavItems.filter(item => item.roles.includes(userRole));

  const formatRoleLabel = (r: AppRole) => {
    switch (r) {
      case 'system_developer': return 'System Developer';
      case 'dba_admin': return 'DBA Administrator';
      case 'auditor': return 'Auditor (Read-Only)';
      case 'application_user': return 'Application User';
      case 'general_user': return 'General User';
      default: return r;
    }
  };

  const getRoleBadgeClass = (r: AppRole) => {
    switch (r) {
      case 'system_developer': return 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 border-purple-200 dark:border-purple-800';
      case 'dba_admin': return 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      case 'auditor': return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      case 'application_user': return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      case 'general_user': return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  };

  return (
    <aside className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between h-screen select-none transition-colors duration-200">
      {/* Brand Header & User Profile Card */}
      <div>
        <div className="p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-lg bg-sentinel-600 flex items-center justify-center text-white font-bold text-lg shadow-sm">
              S
            </div>
            <div>
              <h1 className="font-bold text-base tracking-tight text-slate-900 dark:text-white leading-tight">
                PROJECT SENTINEL
              </h1>
              <p className="text-[11px] font-medium text-sentinel-600 dark:text-sentinel-400">
                Municipal DBA & Audit Suite
              </p>
            </div>
          </div>
          <div className="mt-2.5 flex items-center space-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Production Database Active</span>
          </div>
        </div>

        {/* Authenticated User Profile Badge (Replaces demonstration dropdown) */}
        <div className="p-3.5 mx-3 my-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/60">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 font-bold text-xs uppercase flex-shrink-0">
                {user?.username.charAt(0) || 'U'}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {user?.full_name || user?.username}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  @{user?.username}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between">
            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
              Assigned Role
            </span>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getRoleBadgeClass(userRole)}`}>
              {formatRoleLabel(userRole)}
            </span>
          </div>
        </div>

        {/* Dynamic RBAC-Filtered Navigation Items */}
        <nav className="px-3 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-sentinel-50 dark:bg-sentinel-950/60 text-sentinel-600 dark:text-sentinel-400 border border-sentinel-200 dark:border-sentinel-900 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <Icon className={`w-4 h-4 ${isActive ? 'text-sentinel-600 dark:text-sentinel-400' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className={`text-[9px] font-bold tracking-wider px-1.5 py-0.5 rounded border ${
                    item.badge === 'ADMIN'
                      ? 'bg-purple-100 text-purple-700 border-purple-300 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-800'
                      : item.badge === 'PRIVILEGED'
                      ? 'bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800'
                      : 'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                  }`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Info, Theme Toggle & Logout Action */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">COMP 018 DBA</p>
            <p className="text-[10px] text-slate-500">PUP Unisan Campus</p>
          </div>
          <button
            onClick={toggleTheme}
            aria-label="Toggle Theme"
            className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>

        <button
          onClick={logout}
          className="w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};
