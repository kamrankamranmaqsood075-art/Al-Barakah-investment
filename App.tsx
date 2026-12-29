import { useCallback, useEffect, useState } from 'react';
import type { AdminPublic, PublicConfig, UserPublic } from './shared/types.ts';
import { apiRequest } from './lib/api.ts';
import { AuthView } from './components/AuthView.tsx';
import { UserDashboard } from './components/UserDashboard.tsx';
import { AdminPanel } from './components/AdminPanel.tsx';
import { LangProvider } from './lib/i18n.tsx';
import { OfflineIndicator } from './components/PWAInstallButton.tsx';

type SessionState =
  | { kind: 'none' }
  | { kind: 'user'; token: string; user: UserPublic }
  | { kind: 'admin'; token: string; admin: AdminPublic };

export default function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Session token stays strictly in React memory (never persisted to localStorage/sessionStorage).
  const [session, setSession] = useState<SessionState>({ kind: 'none' });
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'admin'>('login');

  const loadConfig = useCallback(async () => {
    setLoadError(null);
    try {
      const cfg = await apiRequest<PublicConfig>('/api/config/public');
      setConfig(cfg);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to server.');
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleUserLogout = async () => {
    if (session.kind === 'user') {
      await apiRequest('/api/auth/logout', { method: 'POST', token: session.token }).catch(() => undefined);
    }
    setAuthInitialMode('login');
    setSession({ kind: 'none' });
    loadConfig();
  };

  const handleOpenAdminPanel = async () => {
    if (session.kind === 'user') {
      await apiRequest('/api/auth/logout', { method: 'POST', token: session.token }).catch(() => undefined);
    }
    setAuthInitialMode('admin');
    setSession({ kind: 'none' });
    loadConfig();
  };

  const handleAdminLogout = async () => {
    if (session.kind === 'admin') {
      await apiRequest('/api/admin/logout', { method: 'POST', token: session.token }).catch(() => undefined);
    }
    setAuthInitialMode('login');
    setSession({ kind: 'none' });
    loadConfig();
  };

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#060D0B] text-white flex flex-col items-center justify-center p-6 gap-4 text-center">
        <h1 className="font-display text-2xl font-semibold text-[#F5C451]">Al Barakah Baraka Investment</h1>
        <p className="text-sm text-red-300">{loadError}</p>
        <button
          type="button"
          onClick={loadConfig}
          className="px-5 py-2.5 rounded-xl bg-[#10B981] text-[#04120D] text-xs font-semibold"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="min-h-screen bg-[#060D0B] text-slate-300 flex items-center justify-center text-sm">
        Initializing Al Barakah Baraka Investment...
      </div>
    );
  }

  return (
    <LangProvider>
      {session.kind === 'user' ? (
        <UserDashboard
          token={session.token}
          config={config}
          onLogout={handleUserLogout}
          onRefreshConfig={loadConfig}
          onOpenAdminPanel={handleOpenAdminPanel}
        />
      ) : session.kind === 'admin' ? (
        <AdminPanel
          token={session.token}
          admin={session.admin}
          onLogout={handleAdminLogout}
          onConfigUpdated={loadConfig}
        />
      ) : (
        <AuthView
          key={authInitialMode}
          config={config}
          initialMode={authInitialMode}
          onUserAuthenticated={(token, user) => setSession({ kind: 'user', token, user })}
          onAdminAuthenticated={(token, admin) => setSession({ kind: 'admin', token, admin })}
          onConfigChanged={loadConfig}
        />
      )}
      <OfflineIndicator />
    </LangProvider>
  );
}
