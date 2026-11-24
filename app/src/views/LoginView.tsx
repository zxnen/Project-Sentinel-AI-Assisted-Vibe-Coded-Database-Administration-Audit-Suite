import React, { useState } from 'react';
import { Shield, Lock, User, AlertCircle, Sun, Moon, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Please enter both your username and password.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const result = await login(username.trim(), password);
    if (!result.success) {
      setError(result.error || 'Invalid username or password.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center items-center p-4 selection:bg-sentinel-500 selection:text-white transition-colors duration-200">
      {/* Theme Toggle Top Right */}
      <div className="absolute top-4 right-4">
        <button
          onClick={toggleTheme}
          aria-label="Toggle Theme"
          className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white shadow-sm transition-colors"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
      </div>

      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-sentinel-600 text-white font-black text-2xl shadow-md mb-3">
            S
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            PROJECT SENTINEL
          </h1>
          <p className="text-xs font-semibold uppercase tracking-wider text-sentinel-600 dark:text-sentinel-400 mt-0.5">
            Database Administration & Audit Suite
          </p>
          <div className="mt-2 inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Municipal Public Services • PUP Unisan</span>
          </div>
        </div>

        {/* Login Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 shadow-xl shadow-slate-200/50 dark:shadow-none">
          <div className="mb-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              System Authentication
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter your authorized account credentials to access your workspace.
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 flex items-start space-x-2.5 text-xs text-rose-800 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 flex-shrink-0" />
              <span className="font-medium">{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. sysdev, dba_admin, auditor"
                  autoFocus
                  required
                  className="w-full pl-9 pr-3.5 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sentinel-500 focus:border-sentinel-500 transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your account password"
                  required
                  className="w-full pl-9 pr-3.5 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sentinel-500 focus:border-sentinel-500 transition-all font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 flex items-center justify-center space-x-2 py-2.5 px-4 rounded-xl bg-sentinel-600 hover:bg-sentinel-700 text-white font-semibold text-xs shadow-sm transition-all disabled:opacity-50"
            >
              <span>{submitting ? 'Verifying Credentials...' : 'Authenticate & Enter'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Academic Role Matrix Helper */}
          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center space-x-1.5">
              <Shield className="w-3.5 h-3.5 text-sentinel-600 dark:text-sentinel-400" />
              <span>Authorized Application Roles</span>
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
              <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/60 font-mono">sysdev (Developer)</div>
              <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/60 font-mono">dba_admin (DBA)</div>
              <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/60 font-mono">auditor (Audit RO)</div>
              <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/60 font-mono">app_user (Operations)</div>
              <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/60 font-mono col-span-2">general_user (General Staff)</div>
            </div>
            <p className="mt-2 text-[10px] text-slate-400 italic">
              Initial passwords generated during deployment setup. Public sign-up is disabled by design.
            </p>
          </div>
        </div>

        {/* Security Footer Notice */}
        <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 mt-6">
          Protected under Municipal Public Services Security Governance. All access attempts are cryptographically audited.
        </p>
      </div>
    </div>
  );
};
