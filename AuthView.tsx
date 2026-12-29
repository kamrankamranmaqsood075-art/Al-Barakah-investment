import React, { useState } from 'react';
import { Eye, EyeOff, ShieldCheck, ArrowRight, KeyRound } from 'lucide-react';
import type { AdminPublic, PublicConfig, UserPublic } from '../shared/types.ts';
import { apiRequest, formatPkr } from '../lib/api.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface AuthViewProps {
  config: PublicConfig;
  initialMode?: 'login' | 'register' | 'admin';
  onUserAuthenticated: (token: string, user: UserPublic) => void;
  onAdminAuthenticated: (token: string, admin: AdminPublic) => void;
  onConfigChanged: () => void;
}

const HERO_IMG = '/src/assets/images/hero_barakah_vault_1798463596829.jpg';

export function AuthView({
  config,
  initialMode = 'login',
  onUserAuthenticated,
  onAdminAuthenticated,
  onConfigChanged,
}: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'admin'>(initialMode);
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // User login/register state
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');

  // Admin login/bootstrap state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  const handleUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'register') {
        const res = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/register', {
          method: 'POST',
          body: { fullName, mobileNumber, password, confirmPassword, referralCode },
        });
        onUserAuthenticated(res.token, res.user);
      } else {
        const res = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/login', {
          method: 'POST',
          body: { mobileNumber, password },
        });
        onUserAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (config.adminBootstrapRequired) {
        const res = await apiRequest<{ token: string; admin: AdminPublic }>('/api/admin/bootstrap', {
          method: 'POST',
          body: {
            fullName: adminName,
            email: adminEmail,
            password: adminPassword,
            confirmPassword: adminConfirmPassword,
          },
        });
        onConfigChanged();
        onAdminAuthenticated(res.token, res.admin);
      } else {
        const res = await apiRequest<{ token: string; admin: AdminPublic }>('/api/admin/login', {
          method: 'POST',
          body: { email: adminEmail, password: adminPassword },
        });
        onAdminAuthenticated(res.token, res.admin);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060D0B] text-[#E6F1ED] flex flex-col">
      {/* Slim Top Bar */}
      <header className="w-full sticky top-0 z-30 border-b border-[#1A2F27] bg-[#060D0B]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <span className="font-display text-sm sm:text-lg font-semibold tracking-tight text-[#F5C451] min-w-0 truncate">
            <span className="sm:hidden">Al Barakah</span>
            <span className="hidden sm:inline">Al Barakah Baraka Investment</span>
          </span>
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode(mode === 'admin' ? 'login' : 'admin');
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[#0F1D18] hover:bg-[#F5C451]/15 border border-[#F5C451]/45 px-2 sm:px-2.5 h-7 text-[10px] sm:text-[11px] font-semibold text-[#F5C451] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-3 h-3 shrink-0" />
              <span>{mode === 'admin' ? 'Member Login' : 'Admin Panel'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Showcase */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-5 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Visual Editorial Left Column */}
        <section className="lg:col-span-7 relative rounded-3xl overflow-hidden border border-[#1E362E] min-h-[340px] lg:min-h-[580px] flex flex-col justify-end">
          {!heroImgFailed ? (
            <img
              src={HERO_IMG}
              alt="Al Barakah Baraka Investment emerald and brass geometric hall"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#0B231B] via-[#071410] to-[#1A160B]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#050B09] via-[#050B09]/70 to-[#050B09]/25" />

          <div className="relative z-10 p-7 sm:p-10 space-y-5">
            <p className="text-xs font-medium text-[#F5C451] tracking-wide">
              Structured VIP Plans · Daily Sponsored Advertising · Transparent Ledger
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08] max-w-xl [text-wrap:balance]">
              Disciplined advertising rewards backed by verified revenue
            </h1>
            <p className="text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
              Manage 20 structured VIP plans starting at {formatPkr(config.minDeposit)} up to {formatPkr(config.maxDeposit)},
              track daily completed sponsor views, JazzCash and Easypaisa deposits, withdrawals, and tiered referral commissions (5% one-time on PKR 300–600 plans; 3% one-time + 2% daily on ad rewards for PKR 1,000–150,000 plans) in one ledger.
            </p>

            {/* Key Platform Rules */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-white/15">
              <div>
                <div className="text-[11px] text-slate-400">VIP Range</div>
                <div className="font-mono-num text-sm sm:text-base font-semibold text-white mt-0.5">20 Plans</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Deposit Limits</div>
                <div className="font-mono-num text-xs sm:text-sm font-semibold text-[#F5C451] mt-0.5">
                  {formatPkr(config.minDeposit)} – {formatPkr(config.maxDeposit)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Withdrawal Limits</div>
                <div className="font-mono-num text-xs sm:text-sm font-semibold text-emerald-400 mt-0.5">
                  {formatPkr(config.minWithdrawal)} – {formatPkr(config.maxDailyWithdrawal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Referral Rate</div>
                <div className="font-mono-num text-sm sm:text-base font-semibold text-white mt-0.5">
                  5% / 3%+2%
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Auth Form Right Column */}
        <section className="lg:col-span-5 glass-panel rounded-3xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            {mode !== 'admin' ? (
              <>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#08120F] border border-[#1A2F27] mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('login');
                    }}
                    className={`flex-1 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      mode === 'login' ? 'bg-[#10B981] text-[#04120D]' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('register');
                    }}
                    className={`flex-1 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      mode === 'register' ? 'bg-[#10B981] text-[#04120D]' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Register
                  </button>
                </div>

                <h2 className="font-display text-2xl font-semibold text-white">
                  {mode === 'register' ? 'Create member account' : 'Welcome back'}
                </h2>
                <p className="text-sm text-slate-400 mt-1 mb-6">
                  {mode === 'register'
                    ? 'Register with your mobile number — no OTP required. A unique User ID and wallet are created automatically.'
                    : 'Sign in with your registered mobile number and password.'}
                </p>

                <form onSubmit={handleUserSubmit} className="space-y-4">
                  {mode === 'register' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">Full Name</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Muhammad Tariq"
                        className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#10B981]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Mobile Number</label>
                    <input
                      type="tel"
                      required
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="03001234567"
                      className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-[#10B981]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Password</label>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] pl-4 pr-11 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#10B981]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {mode === 'register' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm Password</label>
                        <input
                          type={showPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#10B981]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1.5">
                          Referral Code (Optional)
                        </label>
                        <input
                          type="text"
                          value={referralCode}
                          onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                          placeholder="e.g. BRK1001 or AB-1001"
                          className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451]"
                        />
                      </div>
                    </>
                  )}

                  {error && (
                    <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-200">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-12 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#04120D] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {busy ? 'Please wait...' : mode === 'register' ? 'Create Account & Wallet' : 'Sign In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className="inline-flex items-center gap-2 text-xs text-[#F5C451] mb-3">
                  <ShieldCheck className="w-4 h-4" />
                  Administrator Console
                </div>
                <h2 className="font-display text-2xl font-semibold text-white">
                  {config.adminBootstrapRequired ? 'First-Run Admin Setup' : 'Admin Sign In'}
                </h2>
                <p className="text-sm text-slate-400 mt-1 mb-6">
                  {config.adminBootstrapRequired
                    ? 'No administrator account exists yet. Claim the first admin account below. Once claimed, this setup screen locks automatically.'
                    : 'Sign in using your administrator email and password.'}
                </p>

                <form onSubmit={handleAdminSubmit} className="space-y-4">
                  {config.adminBootstrapRequired && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">Administrator Full Name</label>
                      <input
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Platform Director"
                        className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Admin Email</label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@albarakah.pk"
                      className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Password</label>
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={config.adminBootstrapRequired ? 8 : 1}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder={config.adminBootstrapRequired ? 'Minimum 8 characters' : 'Enter admin password'}
                      className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>

                  {config.adminBootstrapRequired && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm Password</label>
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={adminConfirmPassword}
                        onChange={(e) => setAdminConfirmPassword(e.target.value)}
                        placeholder="Re-enter admin password"
                        className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451]"
                      />
                    </div>
                  )}

                  {error && (
                    <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-200">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-12 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] disabled:opacity-50 text-[#0A120F] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {busy ? 'Verifying...' : config.adminBootstrapRequired ? 'Claim Admin Account' : 'Sign In to Admin Panel'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed pt-6 border-t border-[#1E362E] mt-6">
            Projected advertising rewards are contingent on verified advertiser revenue and active campaign availability. All deposits require manual Transaction ID and screenshot verification.
          </p>
        </section>
      </main>
    </div>
  );
}
