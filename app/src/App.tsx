import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { OverviewView } from './views/OverviewView';
import { SessionsView } from './views/SessionsView';
import { DataViewerView } from './views/DataViewerView';
import { SqlRunnerView } from './views/SqlRunnerView';
import { RbacVerifierView } from './views/RbacVerifierView';
import { AuditLogsView } from './views/AuditLogsView';
import { UserManagementView } from './views/UserManagementView';
import { BackupRestoreView } from './views/BackupRestoreView';
import { LoginView } from './views/LoginView';
import { useAuth } from './context/AuthContext';
import { HealthStatus, SessionInfo, StorageStatus } from './types';
import { Shield } from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || '';

export const App: React.FC = () => {
  const { user, loading: authLoading, authFetch } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('overview');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const fetchTelemetry = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [hRes, sRes, sessRes] = await Promise.allSettled([
        authFetch(`${API_URL}/api/health`),
        authFetch(`${API_URL}/api/telemetry/storage`),
        authFetch(`${API_URL}/api/telemetry/sessions`)
      ]);

      if (hRes.status === 'fulfilled' && hRes.value.ok) {
        setHealth(await hRes.value.json());
      } else {
        setHealth({
          status: 'DOWN',
          latency_ms: 0,
          database: 'Disconnected',
          version: 'PostgreSQL Server Offline',
          server_time: new Date().toISOString(),
          database_time: new Date().toISOString()
        });
      }

      if (sRes.status === 'fulfilled' && sRes.value.ok) {
        setStorage(await sRes.value.json());
      }

      if (sessRes.status === 'fulfilled' && sessRes.value.ok) {
        const json = await sessRes.value.json();
        setSessions(json.sessions || []);
      }
    } catch (err) {
      console.error('Telemetry fetch failed', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchTelemetry();
      const interval = setInterval(fetchTelemetry, 15000);
      return () => clearInterval(interval);
    }
  }, [user]);

  // Loading state while checking active session
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 rounded-2xl bg-sentinel-600 flex items-center justify-center shadow-lg shadow-sentinel-500/25 mb-4 animate-pulse">
          <Shield className="w-6 h-6 text-white" />
        </div>
        <div className="inline-block animate-spin w-6 h-6 border-2 border-sentinel-500 border-t-transparent rounded-full mb-3" />
        <p className="text-sm text-slate-400 font-mono">Verifying Sentinel Security Session...</p>
      </div>
    );
  }

  // If not authenticated, render LoginView
  if (!user) {
    return <LoginView />;
  }

  const getTabTitle = () => {
    switch (currentTab) {
      case 'overview': return 'Database Administration Dashboard';
      case 'users': return 'User Account Provisioning & Security Management';
      case 'sessions': return 'Active Database Sessions & Process Telemetry';
      case 'data-viewer': return 'Municipal Relational Data Explorer';
      case 'sql-runner': return 'Enterprise SQL Execution & Audit Runner';
      case 'rbac-verifier': return 'Role-Based Access Control Live Defense';
      case 'audit-logs': return 'System Audit Trail & Security Timeline';
      case 'backup-restore': return 'Backup & Restore — Phase 2 Resilience';
      default: return 'Project Sentinel';
    }
  };

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans transition-colors duration-200">
      {/* Sidebar Navigation */}
      <Sidebar currentTab={currentTab} setCurrentTab={setCurrentTab} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden">
        <Header 
          title={getTabTitle()} 
          health={health} 
          loading={loading} 
          onRefresh={fetchTelemetry} 
        />

        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-7xl mx-auto">
            {currentTab === 'overview' && (
              <OverviewView
                health={health}
                storage={storage}
                sessionCount={sessions.length}
                loading={loading}
              />
            )}
            {currentTab === 'users' && user.role === 'system_developer' && (
              <UserManagementView />
            )}
            {currentTab === 'sessions' && (
              <SessionsView 
                sessions={sessions} 
                loading={loading} 
                onRefresh={fetchTelemetry} 
              />
            )}
            {currentTab === 'data-viewer' && (
              <DataViewerView apiUrl={API_URL} />
            )}
            {currentTab === 'sql-runner' && (
              <SqlRunnerView apiUrl={API_URL} />
            )}
            {currentTab === 'rbac-verifier' && (
              <RbacVerifierView apiUrl={API_URL} />
            )}
            {currentTab === 'audit-logs' && (
              <AuditLogsView apiUrl={API_URL} />
            )}
            {currentTab === 'backup-restore' &&
              ['system_developer', 'dba_admin', 'auditor'].includes(user.role) && (
              <BackupRestoreView apiUrl={API_URL} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
