import React from 'react';
import { 
  Activity, 
  Database, 
  Terminal, 
  ShieldCheck, 
  FileText, 
  Users, 
  LayoutDashboard,
  Layers,
  Moon,
  Sun,
  ShieldAlert
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useRole } from '../context/RoleContext';
import { AppRole } from '../types';

interface SidebarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, setCurrentTab }) => {
  const { theme, toggleTheme } = useTheme();
  const { currentAppRole, currentDbRole, setAppRole } = useRole();

  const navItems = [
    { id: 'overview', label: 'DBA Overview', icon: LayoutDashboard },
    { id: 'sessions', label: 'Active Sessions', icon: Activity },
    { id: 'data-viewer', label: 'Data Viewer', icon: Database },
    { id: 'sql-runner', label: 'SQL Runner', icon: Terminal },
    { id: 'rbac-verifier', label: 'RBAC Verifier', icon: ShieldCheck, badge: 'DEFENSE' },
    { id: 'audit-logs', label: 'Audit Trail', icon: FileText },
  ];

  const appRoles: AppRole[] = [
    'DBA Administrator',
    'Application User',
    'Auditor',
    'System Developer'
  ];

  return (
    <aside className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between h-screen select-none transition-colors duration-200">
      {/* Brand Header */}
      <div>
        <div className="p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded bg-sentinel-600 flex items-center justify-center text-white font-bold text-lg shadow-sm">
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
          <div className="mt-3 flex items-center space-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Unisan LGU Database</span>
          </div>
        </div>

        {/* Role Switcher Widget */}
        <div className="p-4 mx-3 my-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200/80 dark:border-slate-700/60">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            Demonstration Role
          </label>
          <select 
            value={currentAppRole}
            onChange={(e) => setAppRole(e.target.value as AppRole)}
            className="w-full text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sentinel-500"
          >
            {appRoles.map(role => (
              <option key={role} value={role}>{role}</option>
            ))}
          </select>
          <div className="mt-2 text-[10px] text-slate-500 dark:text-slate-400 flex justify-between items-center">
            <span>DB Role:</span>
            <code className="text-sentinel-600 dark:text-sentinel-400 font-semibold">{currentDbRole}</code>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="px-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-sentinel-50 dark:bg-sentinel-950/60 text-sentinel-600 dark:text-sentinel-400 border border-sentinel-200 dark:border-sentinel-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <Icon className={`w-4 h-4 ${isActive ? 'text-sentinel-600 dark:text-sentinel-400' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="text-[9px] font-bold tracking-wider px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Info & Theme Toggle */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">COMP 018 DBA</p>
          <p className="text-[10px] text-slate-500 dark:text-slate-500">PUP Unisan Campus</p>
        </div>
        <button
          onClick={toggleTheme}
          aria-label="Toggle Theme"
          className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
      </div>
    </aside>
  );
};
