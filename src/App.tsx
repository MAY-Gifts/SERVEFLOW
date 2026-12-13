/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AuthViews } from './components/AuthViews';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { HodDashboard } from './components/HodDashboard';
import { MemberDashboard } from './components/MemberDashboard';
import { apiRequest, setAuthToken } from './utils/apiClient';
import { getSupabaseClient, isSupabaseClientConfigured } from './lib/supabase';
import { getAllowedTabsForRole, getDefaultTabForRole } from './utils/serveflowLogic';
import type { UserProfile, WorkspacePayload } from './types';

function readTokenParamFromUrl(): { mode: 'activate' | 'reset'; token: string } | null {
  const params = new URLSearchParams(window.location.search);
  const activate = params.get('activate');
  if (activate) return { mode: 'activate', token: activate };
  const reset = params.get('reset');
  if (reset) return { mode: 'reset', token: reset };
  return null;
}

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authMode, setAuthMode] = useState<'supabase' | 'local'>('local');
  const [tokenParam, setTokenParam] = useState<{ mode: 'activate' | 'reset'; token: string } | null>(() =>
    readTokenParamFromUrl()
  );

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [toast, setToast] = useState<string>('');
  const [loadError, setLoadError] = useState<string>('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 3500);
  }, []);

  const loadWorkspace = useCallback(async () => {
    const ws = await apiRequest<WorkspacePayload>('/api/workspace');
    setWorkspace(ws);
  }, []);

  const initializeAuth = useCallback(async () => {
    setInitializing(true);
    setLoadError('');
    try {
      const status = await apiRequest<{
        needsSetup: boolean;
        authMode: 'supabase' | 'local';
      }>('/api/auth/status');

      setNeedsSetup(status.needsSetup);
      setAuthMode(status.authMode);

      if (status.needsSetup) {
        setCurrentUser(null);
        setWorkspace(null);
        return;
      }

      if (status.authMode === 'supabase' && isSupabaseClientConfigured) {
        const supa = getSupabaseClient();
        if (supa) {
          const { data } = await supa.auth.getSession();
          if (data.session?.access_token) {
            setAuthToken(data.session.access_token);
          }
        }
      }

      try {
        const me = await apiRequest<{ user: UserProfile }>('/api/auth/me');
        setCurrentUser(me.user);
        setActiveTab(getDefaultTabForRole(me.user.role));
        await loadWorkspace();
      } catch {
        setCurrentUser(null);
        setWorkspace(null);
      }
    } catch (err: any) {
      setLoadError(err.message || 'Unable to connect to ServeFlow server.');
    } finally {
      setInitializing(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    initializeAuth();
  }, [initializeAuth]);

  const handleAuthenticated = async (user: UserProfile) => {
    setNeedsSetup(false);
    setCurrentUser(user);
    setActiveTab(getDefaultTabForRole(user.role));
    await loadWorkspace();
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // proceed clearing client session regardless
    }
    if (isSupabaseClientConfigured) {
      const supa = getSupabaseClient();
      if (supa) await supa.auth.signOut();
    }
    setAuthToken(null);
    setCurrentUser(null);
    setWorkspace(null);
    showToast('Signed out securely.');
  };

  const handleSelectTab = (requestedTab: string) => {
    if (!currentUser) return;
    const allowed = getAllowedTabsForRole(currentUser.role);
    if (allowed.includes(requestedTab)) {
      setActiveTab(requestedTab);
    } else {
      setActiveTab(getDefaultTabForRole(currentUser.role));
    }
  };

  const handleClearTokenParam = () => {
    setTokenParam(null);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#F7F5E9] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#354629] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-[#292D25]/75">Loading ServeFlow...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#F7F5E9] flex items-center justify-center p-6">
        <div className="bg-[#FFFDF5] border border-[#A8B28B]/45 rounded-2xl p-6 max-w-md w-full text-center space-y-3">
          <p className="text-sm font-bold text-[#292D25]">Connection Issue</p>
          <p className="text-xs text-[#292D25]/75">{loadError}</p>
          <button
            type="button"
            onClick={initializeAuth}
            className="px-4 py-2 rounded-xl bg-[#354629] text-[#FFFDF5] text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser || !workspace) {
    return (
      <AuthViews
        needsSetup={needsSetup}
        authMode={authMode}
        tokenParam={tokenParam}
        onAuthenticated={handleAuthenticated}
        onClearTokenParam={handleClearTokenParam}
      />
    );
  }

  const toastBanner = toast ? (
    <div
      role="status"
      className="fixed bottom-5 right-5 z-50 bg-[#354629] text-[#FFFDF5] px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-xs font-semibold"
    >
      <CheckCircle2 className="w-4 h-4 text-[#A8B28B] shrink-0" />
      <span>{toast}</span>
    </div>
  ) : null;

  return (
    <>
      {toastBanner}
      {currentUser.role === 'SUPER_ADMIN' && (
        <SuperAdminDashboard
          user={currentUser}
          workspace={workspace}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onRefresh={loadWorkspace}
          onLogout={handleLogout}
          onNotify={showToast}
        />
      )}
      {currentUser.role === 'HOD' && (
        <HodDashboard
          user={currentUser}
          workspace={workspace}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onRefresh={loadWorkspace}
          onProfileUpdate={(u) => setCurrentUser(u)}
          onLogout={handleLogout}
          onNotify={showToast}
        />
      )}
      {currentUser.role === 'MEMBER' && (
        <MemberDashboard
          user={currentUser}
          workspace={workspace}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onRefresh={loadWorkspace}
          onProfileUpdate={(u) => setCurrentUser(u)}
          onLogout={handleLogout}
          onNotify={showToast}
        />
      )}
    </>
  );
}
