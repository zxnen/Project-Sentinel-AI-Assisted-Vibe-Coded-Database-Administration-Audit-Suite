import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { AuthUser } from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '';

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  authFetch: (endpoint: string, options?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  loading: true,
  login: async () => ({ success: false }),
  logout: async () => {},
  authFetch: async () => new Response(),
});

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('sentinel_token'));
  const [loading, setLoading] = useState<boolean>(true);

  // Authenticated fetch wrapper
  const authFetch = async (endpoint: string, options: RequestInit = {}): Promise<Response> => {
    const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`;
    const headers = new Headers(options.headers || {});

    const currentToken = token || localStorage.getItem('sentinel_token');
    if (currentToken) {
      headers.set('Authorization', `Bearer ${currentToken}`);
    }

    const res = await fetch(url, {
      ...options,
      headers
    });

    if (res.status === 401) {
      // Session expired or invalid on backend
      localStorage.removeItem('sentinel_token');
      setToken(null);
      setUser(null);
    }

    return res;
  };

  // Verify existing token on initial load
  useEffect(() => {
    const initAuth = async () => {
      const savedToken = localStorage.getItem('sentinel_token');
      if (!savedToken) {
        setLoading(false);
        return;
      }

      try {
        const res = await fetch(`${API_BASE}/api/auth/me`, {
          headers: { Authorization: `Bearer ${savedToken}` }
        });

        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          setToken(savedToken);
        } else {
          localStorage.removeItem('sentinel_token');
          setToken(null);
          setUser(null);
        }
      } catch (err) {
        console.error('Session verification error:', err);
      } finally {
        setLoading(false);
      }
    };

    initAuth();
  }, []);

  const login = async (username: string, password: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });

      const data = await res.json();

      if (!res.ok) {
        return { success: false, error: data.error || 'Authentication failed.' };
      }

      localStorage.setItem('sentinel_token', data.token);
      setToken(data.token);
      setUser(data.user);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: 'Could not connect to authentication server.' };
    }
  };

  const logout = async () => {
    try {
      const currentToken = token || localStorage.getItem('sentinel_token');
      if (currentToken) {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentToken}` }
        }).catch(() => {});
      }
    } finally {
      localStorage.removeItem('sentinel_token');
      setToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, authFetch }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
