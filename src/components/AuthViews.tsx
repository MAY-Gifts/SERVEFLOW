import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { SF_MOTION } from './DesignSystem';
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
  const box = size === 'sm' ? 'w-9 h-9 text-sm rounded-xl' : 'w-11 h-11 text-base rounded-xl';
  return (
    <div
      className={`${box} bg-[#073B30] text-[#FFFFFF] font-extrabold tracking-tight flex items-center justify-center shrink-0 shadow-xs`}
    >
      SF
    </div>
  );
}

const inputBaseClass =
  'w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#78865A]/35 rounded-xl text-sm text-[#1C3029] placeholder:text-[#718177]/65 transition-colors focus:outline-none focus:border-[#073B30] focus:ring-2 focus:ring-[#073B30]/15';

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

  // Sub-views: 'home' | 'login' | 'forgot' | 'setup' | 'token'
  const [view, setView] = useState<'home' | 'login' | 'forgot' | 'setup' | 'token'>(
    tokenParam ? 'token' : needsSetup ? 'setup' : 'home'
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
      setView('home');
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
    <div className="min-h-screen bg-[#F5F3E9] text-[#1C3029] flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={SF_MOTION.staggerChild}
        className={`sm:mx-auto sm:w-full ${view === 'home' ? 'sm:max-w-[500px]' : 'sm:max-w-[440px]'}`}
      >
        <div className="flex items-center justify-between mb-7 px-2">
          <div className="flex items-center gap-3">
            <ServeFlowMark />
            <div className="text-left">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#1C3029] leading-none">
                ServeFlow
              </h1>
              <p className="text-xs font-semibold text-[#78865A] mt-1 tracking-wide">
                Plan. Serve. Deliver.
              </p>
            </div>
          </div>
          {view !== 'home' && view !== 'setup' && (
            <button
              type="button"
              onClick={() => setView('home')}
              className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
            >
              Home
            </button>
          )}
        </div>

        <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl shadow-sm p-7 sm:p-9 overflow-hidden">
          <AnimatePresence mode="wait">
            {/* PROFESSIONAL HOMEPAGE LANDING VIEW */}
            {view === 'home' && (
              <motion.div
                key="auth-home"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
                className="space-y-6 text-center sm:text-left"
              >
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2E8] text-[#073B30] text-xs font-bold mb-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>RCCG True Vine Assembly · Media Team</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1C3029] tracking-tight leading-tight">
                  Plan. Serve. Deliver.
                </h2>
                <p className="text-sm text-[#718177] leading-relaxed">
                  ServeFlow is a dedicated digital workspace engineered to coordinate media team members, assign responsibilities, monitor task completion, manage deadlines, and elevate Sunday service preparation with accountability and excellence.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="p-4 rounded-xl bg-[#F5F3E9]/60 border border-[#78865A]/20 text-left">
                    <p className="text-xs font-bold text-[#073B30]">Task & Accountability</p>
                    <p className="text-[11px] text-[#718177] mt-1">Assignments, progress updates, HOD reviews, and approvals.</p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#F5F3E9]/60 border border-[#78865A]/20 text-left">
                    <p className="text-xs font-bold text-[#073B30]">Sunday Service Prep</p>
                    <p className="text-[11px] text-[#718177] mt-1">Broadcast readiness, projection scheduling, and roster tracking.</p>
                  </div>
                </div>

                <div className="pt-4 flex flex-col sm:flex-row items-center gap-3">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.99 }}
                    transition={SF_MOTION.buttonTap}
                    onClick={() => setView('login')}
                    className="w-full sm:flex-1 min-h-[44px] py-2.5 px-5 bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] font-semibold rounded-xl text-sm transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-2"
                  >
                    <span>Sign In to Workspace</span>
                  </motion.button>
                  {needsSetup && (
                    <button
                      type="button"
                      onClick={() => setView('setup')}
                      className="w-full sm:w-auto min-h-[44px] py-2.5 px-4 bg-[#FFFFFF] border border-[#78865A]/40 hover:bg-[#F5F3E9] text-[#1C3029] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                    >
                      Initial Setup
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-center text-[#718177] pt-2">
                  Secure Role-Based Access · Encrypted Sessions · Cloudflare Workers
                </p>
              </motion.div>
            )}

            {/* FIRST-RUN SUPER ADMIN PROVISIONING */}
            {view === 'setup' && (
              <motion.div
                key="auth-setup"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
              >
                <div className="mb-6">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#073B30] mb-2">
                    <ShieldCheck className="w-4 h-4 text-[#78865A]" />
                    <span>Initial Administrator Provisioning</span>
                  </div>
                  <h2 className="text-xl font-bold text-[#1C3029]">Set up RCCG True Vine Assembly</h2>
                  <p className="text-sm text-[#718177] mt-1">
                    Create the primary Super Administrator account for the Media Team workspace.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleBootstrap} className="space-y-4">
                  <div>
                    <label htmlFor="setup-name" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Administrator Full Name
                    </label>
                    <input
                      id="setup-name"
                      type="text"
                      required
                      value={setupName}
                      onChange={(e) => setSetupName(e.target.value)}
                      placeholder="e.g. Pastor Adebayo"
                      className={inputBaseClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-email" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="setup-email"
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      placeholder="admin@truevineassembly.org"
                      className={inputBaseClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-phone" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Phone Number (Optional)
                    </label>
                    <input
                      id="setup-phone"
                      type="tel"
                      value={setupPhone}
                      onChange={(e) => setSetupPhone(e.target.value)}
                      placeholder="+234 800 000 0000"
                      className={inputBaseClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-password" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Password (8+ characters, letters & numbers)
                    </label>
                    <div className="relative">
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        className={`${inputBaseClass} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-[#718177] hover:text-[#1C3029] hover:bg-[#F5F3E9] transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="setup-confirm" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      id="setup-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={setupConfirm}
                      onChange={(e) => setSetupConfirm(e.target.value)}
                      className={inputBaseClass}
                    />
                  </div>

                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileTap={{ scale: 0.99 }}
                    transition={SF_MOTION.buttonTap}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#073B30] hover:bg-[#174D3C] disabled:opacity-60 text-[#FFFFFF] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                  >
                    {loading ? 'Provisioning Workspace...' : 'Create Super Admin & Continue'}
                  </motion.button>
                </form>
              </motion.div>
            )}

            {/* STANDARD LOGIN VIEW */}
            {view === 'login' && (
              <motion.div
                key="auth-login"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
              >
                <div className="mb-6">
                  <h2 className="text-xl font-bold text-[#1C3029]">Welcome back.</h2>
                  <p className="text-sm text-[#718177] mt-1">
                    Sign in to access your Media Team workspace.
                  </p>
                </div>

                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    role="alert"
                    className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </motion.div>
                )}
                {infoMsg && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-4 p-3 rounded-xl bg-[#DDF2E8] border border-[#073B30]/20 text-xs text-[#073B30] flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{infoMsg}</span>
                  </motion.div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Email address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#78865A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@truevineassembly.org"
                        className={`${inputBaseClass} pl-10`}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="login-password" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#78865A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={`${inputBaseClass} pl-10 pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-[#718177] hover:text-[#1C3029] hover:bg-[#F5F3E9] transition-colors cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 min-h-[36px]">
                    <label className="inline-flex items-center gap-2 text-[#1C3029] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-[#78865A]/50 accent-[#073B30] cursor-pointer"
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
                      className="font-semibold text-[#073B30] hover:text-[#174D3C] hover:underline py-1 cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileTap={{ scale: 0.99 }}
                    transition={SF_MOTION.buttonTap}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#073B30] hover:bg-[#174D3C] disabled:opacity-60 text-[#FFFFFF] font-semibold rounded-xl text-sm transition-colors cursor-pointer shadow-xs"
                  >
                    {loading ? 'Signing in...' : 'Sign In'}
                  </motion.button>
                </form>

                <p className="mt-6 pt-5 border-t border-[#78865A]/20 text-xs text-center text-[#718177]">
                  RCCG True Vine Assembly · Media Team Internal Platform
                </p>
              </motion.div>
            )}

            {/* FORGOT PASSWORD VIEW */}
            {view === 'forgot' && (
              <motion.div
                key="auth-forgot"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
              >
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfoMsg('');
                    setView('login');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#78865A] hover:text-[#073B30] mb-4 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to sign in</span>
                </button>

                <h2 className="text-xl font-bold text-[#1C3029]">Reset your password</h2>
                <p className="text-sm text-[#718177] mt-1 mb-5">
                  Enter your registered Media Team email to initiate an account reset.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}
                {infoMsg && (
                  <div className="mb-4 p-3 rounded-xl bg-[#DDF2E8] border border-[#073B30]/20 text-xs text-[#073B30] flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{infoMsg}</span>
                  </div>
                )}

                <form onSubmit={handleForgotPassword} className="space-y-4">
                  <div>
                    <label htmlFor="forgot-email" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                      Email address
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@truevineassembly.org"
                      className={inputBaseClass}
                    />
                  </div>
                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileTap={{ scale: 0.99 }}
                    transition={SF_MOTION.buttonTap}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#073B30] hover:bg-[#174D3C] disabled:opacity-60 text-[#FFFFFF] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                  >
                    {loading ? 'Sending request...' : 'Request Password Reset'}
                  </motion.button>
                </form>
              </motion.div>
            )}

            {/* ACCOUNT ACTIVATION / TOKEN PASSWORD RESET */}
            {view === 'token' && tokenParam && (
              <motion.div
                key="auth-token"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
              >
                <h2 className="text-xl font-bold text-[#1C3029]">
                  {tokenParam.mode === 'reset' ? 'Set New Password' : 'Activate Your Account'}
                </h2>
                {tokenInfo ? (
                  <p className="text-sm text-[#718177] mt-1 mb-5">
                    Welcome, <span className="font-semibold text-[#1C3029]">{tokenInfo.fullName}</span> ({tokenInfo.email}). Choose a secure password to continue.
                  </p>
                ) : (
                  <p className="text-sm text-[#718177] mt-1 mb-5">Verifying your secure access link...</p>
                )}

                {error && (
                  <div
                    role="alert"
                    className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {tokenInfo && (
                  <form onSubmit={handleCompleteToken} className="space-y-4">
                    <div>
                      <label htmlFor="token-pw" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                        New Password (8+ characters, letters & numbers)
                      </label>
                      <input
                        id="token-pw"
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className={inputBaseClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="token-pw-confirm" className="block text-xs font-semibold text-[#1C3029] mb-1.5">
                        Confirm Password
                      </label>
                      <input
                        id="token-pw-confirm"
                        type="password"
                        required
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className={inputBaseClass}
                      />
                    </div>
                    <motion.button
                      type="submit"
                      disabled={loading}
                      whileTap={{ scale: 0.99 }}
                      transition={SF_MOTION.buttonTap}
                      className="w-full min-h-[44px] py-2.5 px-4 bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] font-semibold rounded-xl text-sm transition-colors cursor-pointer"
                    >
                      {loading ? 'Saving...' : 'Save Password & Continue'}
                    </motion.button>
                  </form>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
