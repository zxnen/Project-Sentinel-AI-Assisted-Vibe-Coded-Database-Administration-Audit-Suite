import React, { useState, useEffect } from 'react';
import { Database, Search, ChevronLeft, ChevronRight, Filter, Download, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface DataViewerViewProps {
  apiUrl: string;
}

export const DataViewerView: React.FC<DataViewerViewProps> = ({ apiUrl }) => {
  const { user, authFetch } = useAuth();

  const allTables = [
    'citizens', 'businesses', 'business_permits', 'departments', 'staff',
    'complaints', 'service_requests', 'facilities', 'assets', 'system_audit_logs'
  ];

  // RBAC Table Visibility: general_user only sees non-sensitive public reference data;
  // application_user is blocked from system_audit_logs;
  // dba_admin, auditor, system_developer see all tables.
  const tables = React.useMemo(() => {
    if (user?.role === 'general_user') {
      return ['departments', 'facilities', 'assets'];
    }
    if (user?.role === 'application_user') {
      return allTables.filter(t => t !== 'system_audit_logs');
    }
    return allTables;
  }, [user?.role]);

  const [selectedTable, setSelectedTable] = useState(tables[0] || 'departments');
  const [data, setData] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [limit, setLimit] = useState(20);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tables.includes(selectedTable)) {
      setSelectedTable(tables[0] || 'departments');
    }
  }, [tables, selectedTable]);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`${apiUrl}/api/data/${selectedTable}?limit=${limit}&offset=${offset}&search=${encodeURIComponent(submittedSearch)}`);
      const json = await res.json();
      if (res.ok) {
        setData(json.data || []);
        setTotalRecords(json.total_records || 0);
      } else {
        setError(json.error || 'Failed to fetch table records');
        setData([]);
      }
    } catch (err: any) {
      setError('Connection error: ' + err.message);
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTable, limit, offset, submittedSearch]);

  const columns = data.length > 0 ? Object.keys(data[0]) : [];

  return (
    <div className="space-y-4">
      {/* RBAC Notice if restricted */}
      {user?.role === 'general_user' && (
        <div className="p-3.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 flex items-center space-x-3 text-xs text-blue-800 dark:text-blue-300">
          <ShieldAlert className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
          <div>
            <strong className="font-semibold">Least-Privilege Role View: General User</strong>
            <p className="mt-0.5">
              Access is scoped strictly to non-confidential municipal reference tables (<code className="font-mono font-bold">departments, facilities, assets</code>). Citizen identities, business tax permits, and security audit logs are restricted.
            </p>
          </div>
        </div>
      )}

      {/* Control Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        {/* Table Selector */}
        <div className="flex items-center space-x-2">
          <Database className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
          <span className="text-xs font-semibold uppercase text-slate-500">Table:</span>
          <select
            value={selectedTable}
            onChange={(e) => { setSelectedTable(e.target.value); setSearch(''); setSubmittedSearch(''); setOffset(0); }}
            className="text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sentinel-500"
          >
            {tables.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <span className="text-xs font-medium text-slate-400">
            ({totalRecords.toLocaleString()} rows)
          </span>
        </div>

        {/* Search & Actions */}
        <div className="flex items-center space-x-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search in table..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { setSubmittedSearch(search); setOffset(0); } }}
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-sentinel-500 w-48 text-slate-800 dark:text-slate-200"
            />
          </div>

          <select
            value={limit}
            onChange={(e) => { setLimit(Number(e.target.value)); setOffset(0); }}
            className="text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none"
          >
            <option value={10}>10 rows</option>
            <option value={20}>20 rows</option>
            <option value={50}>50 rows</option>
            <option value={100}>100 rows</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-mono">
          {error}
        </div>
      )}

      {/* Table Data View */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[580px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold sticky top-0 z-10 backdrop-blur-sm">
              <tr>
                {columns.map((col) => (
                  <th key={col} className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={columns.length || 1} className="py-12 text-center text-slate-400">
                    <div className="inline-block animate-spin w-5 h-5 border-2 border-sentinel-600 border-t-transparent rounded-full mb-2"></div>
                    <p>Loading table records...</p>
                  </td>
                </tr>
              ) : data.length === 0 ? (
                <tr>
                  <td colSpan={columns.length || 1} className="py-12 text-center text-slate-400 italic">
                    No records found in {selectedTable}. Run the ETL ingestion to populate.
                  </td>
                </tr>
              ) : (
                data.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                    {columns.map((col) => {
                      const val = row[col];
                      let displayVal = val;
                      if (typeof val === 'boolean') {
                        displayVal = val ? 'TRUE' : 'FALSE';
                      } else if (typeof val === 'object' && val !== null) {
                        displayVal = JSON.stringify(val);
                      }
                      return (
                        <td key={col} className="py-2.5 px-4 whitespace-nowrap font-sans text-slate-700 dark:text-slate-300">
                          {displayVal === null || displayVal === undefined ? (
                            <span className="text-slate-400 italic font-mono text-[10px]">NULL</span>
                          ) : String(displayVal)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>
            {loading && totalRecords === 0 ? 'Loading records…' : <>Showing <strong className="text-slate-700 dark:text-slate-300">{Math.min(offset + 1, totalRecords)}</strong> to{' '}
            <strong className="text-slate-700 dark:text-slate-300">{Math.min(offset + limit, totalRecords)}</strong> of{' '}
            <strong className="text-slate-700 dark:text-slate-300">{totalRecords.toLocaleString()}</strong> records</>}
          </span>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setOffset(Math.max(0, offset - limit))}
              disabled={offset === 0}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono text-xs">
              Page {Math.floor(offset / limit) + 1} of {Math.max(1, Math.ceil(totalRecords / limit))}
            </span>
            <button
              onClick={() => setOffset(offset + limit)}
              disabled={offset + limit >= totalRecords}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
