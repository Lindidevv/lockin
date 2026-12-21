import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { SafeUser } from '../../shared/types';
import { api } from './api';

interface AuthContextValue {
  user: SafeUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setUser: (u: SafeUser | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<SafeUser | null>(null);
  const [loading, setLoading] = useState(true);

  const applyTheme = useCallback((theme: 'paper' | 'studio' | undefined) => {
    if (theme === 'studio') {
      document.documentElement.setAttribute('data-theme', 'studio');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }, []);

  const setUser = useCallback(
    (u: SafeUser | null) => {
      setUserState(u);
      applyTheme(u?.theme);
    },
    [applyTheme],
  );

  const refresh = useCallback(async () => {
    try {
      const res = await api.me();
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, [setUser]);

  return (
    <AuthContext.Provider value={{ user, loading, refresh, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
