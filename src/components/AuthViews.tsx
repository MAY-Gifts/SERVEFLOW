import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, Mail, ShieldCheck, ArrowLeft } from 'lucide-react';
import { apiRequest, setAuthToken } from '../utils/apiClient';
import { getSupabaseClient, isSupabaseClientConfigured } from '../lib/supabase';
import { validatePasswordStrength } from '../utils/serveflowLogic';
import type { UserProfile } from '../types';

interface AuthViewsProps {
  needsSetup: boolean;
  authMode: 'supabase' | 'local';
  tokenParam: { mode: 'activate' | 'reset'; token: string } | null;
  onAuthenticated: (user: UserProfile) => void;
  onClearTokenParam: () => void;
}

export function ServeFlowMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-9 h-9 text-sm rounded-lg' : 'w-11 h-11 text-base rounded-xl';
  return (
    <div className={`${box} bg-[#354629] text-[#FFFDF5] font-extrabold tracking-tight flex items-center justify-center shrink-0`}>
      SF
    </div>
  );
}

export function AuthViews({
  needsSetup,
  authMode,
  tokenParam,
  onAuthenticated,
  onClearTokenParam,
}: AuthViewsProps) {
  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Sub-views: 'login' | 'forgot' | 'setup' | 'token'
  const [view, setView] = useState<'login' | 'forgot' | 'setup' | 'token'>(
    tokenParam ? 'token' : needsSetup ? 'setup' : 'login'
  );

  // Setup state
  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Token activation / reset state
  const [tokenInfo, setTokenInfo] = useState<{ fullName: string; email: string; role: string } | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  useEffect(() => {
    if (tokenParam) {
      setView('token');
      apiRequest(`/api/auth/token-info?mode=${tokenParam.mode}&token=${encodeURIComponent(tokenParam.token)}`)
        .then((res) => setTokenInfo(res))
        .catch((err) => setError(err.message || 'This activation or reset link is invalid or expired.'));
    } else if (needsSetup) {
      setView('setup');
    } else {
      setView('login');
    }
  }, [needsSetup, tokenParam]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (setupName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    const pwCheck = validatePasswordStrength(setupPassword);
    if (!pwCheck.valid) {
      setError(pwCheck.error || 'Password does not meet security requirements.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          fullName: setupName.trim(),
          email: setupEmail.trim(),
          phone: setupPhone.trim(),
          password: setupPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Unable to create initial administrator account.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setLoading(true);
    try {
      if (authMode === 'supabase' && isSupabaseClientConfigured) {
        const supa = getSupabaseClient();
        if (supa) {
          const { data: authData, error: authErr } = await supa.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
          if (authErr || !authData.session) {
            throw new Error(authErr?.message || 'Invalid login credentials.');
          }
          setAuthToken(authData.session.access_token);
          const me = await apiRequest<{ user: UserProfile }>('/api/auth/me');
          onAuthenticated(me.user);
          return;
        }
      }

      const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          rememberMe,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Unable to sign in. Please verify your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!email.trim()) {
      setError('Please enter your account email address.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setInfoMsg(res.message);
    } catch (err: any) {
      setError(err.message || 'Unable to process password reset request.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenParam) return;
    setError('');
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      setError(pwCheck.error || 'Invalid password.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiRequest('/api/auth/complete-token', {
        method: 'POST',
        body: JSON.stringify({
          token: tokenParam.token,
          mode: tokenParam.mode,
          newPassword,
        }),
      });
      setInfoMsg('Your password has been set. You can now sign in with your email and new password.');
      onClearTokenParam();
      setView('login');
    } catch (err: any) {
      setError(err.message || 'Unable to complete verification.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F5E9] text-[#292D25] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex items-center justify-center gap-3 mb-6">
          <ServeFlowMark />
          <div className="text-left">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#292D25] leading-none">ServeFlow</h1>
            <p className="text-xs font-semibold text-[#657442] mt-1 tracking-wide">Plan. Serve. Deliver.</p>
          </div>
        </div>

        <div className="bg-[#FFFDF5] border border-[#A8B28B]/45 rounded-2xl shadow-sm p-7 sm:p-9">
          {/* FIRST-RUN SUPER ADMIN PROVISIONING */}
          {view === 'setup' && (
            <div>
              <div className="mb-6">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#354629] mb-2">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Initial Administrator Provisioning</span>
                </div>
                <h2 className="text-xl font-bold text-[#292D25]">Set up RCCG True Vine Assembly</h2>
                <p className="text-sm text-[#292D25]/70 mt-1">
                  Create the primary Super Administrator account for the Media Team workspace.
                </p>
              </div>

              {error && (
                <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleBootstrap} className="space-y-4">
                <div>
                  <label htmlFor="setup-name" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Administrator Full Name
                  </label>
                  <input
                    id="setup-name"
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    placeholder="e.g. Pastor Adebayo"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                  />
                </div>
                <div>
                  <label htmlFor="setup-email" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="setup-email"
                    type="email"
                    required
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    placeholder="admin@truevineassembly.org"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                  />
                </div>
                <div>
                  <label htmlFor="setup-phone" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Phone Number (Optional)
                  </label>
                  <input
                    id="setup-phone"
                    type="tel"
                    value={setupPhone}
                    onChange={(e) => setSetupPhone(e.target.value)}
                    placeholder="+234 800 000 0000"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                  />
                </div>
                <div>
                  <label htmlFor="setup-password" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Password (8+ characters, letters & numbers)
                  </label>
                  <div className="relative">
                    <input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-[#292D25]/60 hover:text-[#292D25]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="setup-confirm" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#354629] hover:bg-[#29361F] disabled:opacity-60 text-[#FFFDF5] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Provisioning Workspace...' : 'Create Super Admin & Continue'}
                </button>
              </form>
            </div>
          )}

          {/* STANDARD LOGIN VIEW */}
          {view === 'login' && (
            <div>
              <div className="mb-6">
                <h2 className="text-xl font-bold text-[#292D25]">Welcome back.</h2>
                <p className="text-sm text-[#292D25]/70 mt-1">
                  Sign in to access your Media Team workspace.
                </p>
              </div>

              {error && (
                <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {infoMsg && (
                <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#657442] absolute left-3.5 top-3" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@truevineassembly.org"
                      className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#657442] absolute left-3.5 top-3" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-10 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-[#292D25]/60 hover:text-[#292D25] p-0.5"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <label className="inline-flex items-center gap-2 text-[#292D25]/80 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-[#A8B28B] text-[#354629] focus:ring-[#657442]"
                    />
                    <span>Remember session</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfoMsg('');
                      setView('forgot');
                    }}
                    className="font-semibold text-[#354629] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#354629] hover:bg-[#29361F] disabled:opacity-60 text-[#FFFDF5] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              <p className="mt-6 pt-5 border-t border-[#A8B28B]/25 text-xs text-center text-[#292D25]/65">
                RCCG True Vine Assembly · Media Team Internal Platform
              </p>
            </div>
          )}

          {/* FORGOT PASSWORD VIEW */}
          {view === 'forgot' && (
            <div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInfoMsg('');
                  setView('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#657442] hover:text-[#354629] mb-4"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to sign in</span>
              </button>

              <h2 className="text-xl font-bold text-[#292D25]">Reset your password</h2>
              <p className="text-sm text-[#292D25]/70 mt-1 mb-5">
                Enter your registered Media Team email to initiate an account reset.
              </p>

              {error && (
                <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {infoMsg && (
                <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                    Email address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@truevineassembly.org"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm text-[#292D25] focus:outline-none focus:ring-2 focus:ring-[#657442]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#354629] hover:bg-[#29361F] disabled:opacity-60 text-[#FFFDF5] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Sending request...' : 'Request Password Reset'}
                </button>
              </form>
            </div>
          )}

          {/* ACCOUNT ACTIVATION / TOKEN PASSWORD RESET */}
          {view === 'token' && tokenParam && (
            <div>
              <h2 className="text-xl font-bold text-[#292D25]">
                {tokenParam.mode === 'reset' ? 'Set New Password' : 'Activate Your Account'}
              </h2>
              {tokenInfo ? (
                <p className="text-sm text-[#292D25]/70 mt-1 mb-5">
                  Welcome, <span className="font-semibold text-[#292D25]">{tokenInfo.fullName}</span> ({tokenInfo.email}). Choose a secure password to continue.
                </p>
              ) : (
                <p className="text-sm text-[#292D25]/70 mt-1 mb-5">Verifying your secure access link...</p>
              )}

              {error && (
                <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {tokenInfo && (
                <form onSubmit={handleCompleteToken} className="space-y-4">
                  <div>
                    <label htmlFor="token-pw" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                      New Password (8+ characters, letters & numbers)
                    </label>
                    <input
                      id="token-pw"
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#657442]"
                    />
                  </div>
                  <div>
                    <label htmlFor="token-pw-confirm" className="block text-xs font-semibold text-[#292D25] mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      id="token-pw-confirm"
                      type="password"
                      required
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-[#A8B28B]/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#657442]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                  >
                    {loading ? 'Saving...' : 'Save Password & Continue'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
