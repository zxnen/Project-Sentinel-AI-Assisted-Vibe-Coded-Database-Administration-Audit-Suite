import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { OverviewView } from './views/OverviewView';
import { SessionsView } from './views/SessionsView';
import { DataViewerView } from './views/DataViewerView';
import { SqlRunnerView } from './views/SqlRunnerView';
import { RbacVerifierView } from './views/RbacVerifierView';
import { AuditLogsView } from './views/AuditLogsView';
import { HealthStatus, SessionInfo, StorageStatus } from './types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export const App: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<string>('overview');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const fetchTelemetry = async () => {
    setLoading(true);
    try {
      const [hRes, sRes, sessRes] = await Promise.allSettled([
        fetch(`${API_URL}/api/health`),
        fetch(`${API_URL}/api/telemetry/storage`),
        fetch(`${API_URL}/api/telemetry/sessions`)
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
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 15000);
    return () => clearInterval(interval);
  }, []);

  const getTabTitle = () => {
    switch (currentTab) {
      case 'overview': return 'Database Administration Dashboard';
      case 'sessions': return 'Active Database Sessions & Process Telemetry';
      case 'data-viewer': return 'Municipal Relational Data Explorer';
      case 'sql-runner': return 'Enterprise SQL Execution & Audit Runner';
      case 'rbac-verifier': return 'Role-Based Access Control Live Defense';
      case 'audit-logs': return 'System Audit Trail & Security Timeline';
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
              />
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
          </div>
        </main>
      </div>
    </div>
  );
};
