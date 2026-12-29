import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Check,
  Clock,
  Copy,
  Crown,
  Headphones,
  History,
  Home,
  KeyRound,
  LogOut,
  MoreVertical,
  PlaySquare,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import type { PublicConfig, UserDashboardPayload, VipPlan } from '../shared/types.ts';
import { apiRequest, formatCountdownHms, formatDateTime, formatPkr, maskMobileNumber } from '../lib/api.ts';
import { UserVipPlans } from './UserVipPlans.tsx';
import { UserAdsPanel } from './UserAdsPanel.tsx';
import { UserWalletView } from './UserWalletView.tsx';
import { SupportWidget } from './SupportWidget.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { LangToggle, useLang } from '../lib/i18n.tsx';

type TabKey = 'home' | 'plans' | 'wallet' | 'history' | 'profile';

interface UserDashboardProps {
  token: string;
  config: PublicConfig;
  onLogout: () => void;
  onRefreshConfig?: () => void;
  onOpenAdminPanel?: () => void;
}

export function UserDashboard({ token, config, onLogout, onRefreshConfig, onOpenAdminPanel }: UserDashboardProps) {
  const { isUrdu } = useLang();
  const [tab, setTab] = useState<TabKey>('home');
  const [homeSubTab, setHomeSubTab] = useState<'overview' | 'ads'>('overview');
  const [dashboard, setDashboard] = useState<UserDashboardPayload | null>(null);
  const [plans, setPlans] = useState<VipPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'transactions' | 'deposits' | 'withdrawals' | 'plans' | 'referrals'>('transactions');
  const [walletInitialMode, setWalletInitialMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [walletModeNonce, setWalletModeNonce] = useState(0);
  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [supportOpenCount, setSupportOpenCount] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showMoreMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showMoreMenu]);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [dashRes, plansRes] = await Promise.all([
        apiRequest<UserDashboardPayload>('/api/user/dashboard', { token }),
        apiRequest<{ plans: VipPlan[] }>('/api/plans', { token }),
      ]);
      setDashboard(dashRes);
      setPlans(plansRes.plans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your dashboard.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadAll();
    const interval = setInterval(() => {
      apiRequest<UserDashboardPayload>('/api/user/dashboard', { token })
        .then((dashRes) => setDashboard(dashRes))
        .catch(() => undefined);
    }, 20000);
    return () => clearInterval(interval);
  }, [loadAll, token]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const markAllRead = async () => {
    try {
      await apiRequest('/api/user/notifications/read-all', { method: 'POST', token });
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              unreadNotifications: 0,
              notifications: prev.notifications.map((n) => ({ ...n, read: true })),
            }
          : prev
      );
    } catch {
      // ignore non-critical error
    }
  };

  const markOneRead = async (id: string) => {
    try {
      await apiRequest(`/api/user/notifications/${id}/read`, { method: 'POST', token });
      setDashboard((prev) => {
        if (!prev) return prev;
        const nextList = prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
        return {
          ...prev,
          notifications: nextList,
          unreadNotifications: nextList.filter((n) => !n.read).length,
        };
      });
    } catch {
      // ignore non-critical error
    }
  };

  const copyReferral = async () => {
    if (!dashboard) return;
    try {
      await navigator.clipboard.writeText(dashboard.user.referralCode);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      setCopiedRef(false);
    }
  };

  const navItems: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'home', label: isUrdu ? 'ہوم' : 'Home', icon: Home },
    { key: 'plans', label: isUrdu ? 'VIP پلانز' : 'VIP Plans', icon: Crown },
    { key: 'wallet', label: isUrdu ? 'والٹ' : 'Wallet', icon: Wallet },
    { key: 'history', label: isUrdu ? 'ہسٹری' : 'History', icon: History },
    { key: 'profile', label: isUrdu ? 'پروفائل' : 'Profile', icon: UserIcon },
  ];

  const switchTab = (next: TabKey) => {
    setTab(next);
    setShowMoreMenu(false);
    if (next === 'plans' || next === 'wallet') {
      onRefreshConfig?.();
      loadAll();
    }
  };

  const openWalletMode = (mode: 'deposit' | 'withdraw') => {
    setWalletInitialMode(mode);
    setWalletModeNonce((n) => n + 1);
    switchTab('wallet');
  };

  const openHistorySection = (section: 'transactions' | 'deposits' | 'withdrawals' | 'plans' | 'referrals') => {
    setHistoryFilter(section);
    switchTab('history');
  };

  if (loading && !dashboard) {
    return (
      <div className="min-h-screen bg-[#060D0B] flex items-center justify-center p-6">
        <div className="text-sm text-slate-300">Loading your Al Barakah dashboard...</div>
      </div>
    );
  }

  if (error && !dashboard) {
    return (
      <div className="min-h-screen bg-[#060D0B] flex flex-col items-center justify-center p-6 gap-4 text-center">
        <div className="text-sm text-red-300">{error}</div>
        <button
          type="button"
          onClick={loadAll}
          className="px-5 py-2.5 rounded-xl bg-[#10B981] text-[#04120D] text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!dashboard) return null;

  const {
    user,
    activeInvestments,
    dailyAdStats,
    referrals,
    transactions,
    deposits,
    withdrawals,
    investmentHistory,
    notifications,
    withdrawalCooldown,
    withdrawalGate,
  } = dashboard;
  const totalEarnings = user.totalAdRewards + user.totalReferralCommission;
  const activePlan = activeInvestments[0] ?? null;
  const isWithdrawalCooldownActive = Boolean(
    withdrawalCooldown?.unlockTimeMs && nowMs < withdrawalCooldown.unlockTimeMs
  );

  return (
    <div className="min-h-screen bg-[#060D0B] text-[#E6F1ED] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-[#08120F] border-r border-[#1A2F27] p-5 justify-between z-30">
        <div>
          <div className="font-display text-lg font-semibold text-[#F5C451] tracking-tight pb-6 border-b border-[#1A2F27]">
            Al Barakah Baraka
          </div>

          <nav className="mt-6 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => switchTab(item.key)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#10B981]/18 text-[#F5C451] border border-[#10B981]/30'
                      : 'text-slate-300 hover:bg-white/[0.04] hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 pt-5 border-t border-[#1A2F27]">
          <div className="px-1">
            <div className="text-xs font-medium text-white truncate">{user.fullName}</div>
            <div className="text-[11px] font-mono-num text-emerald-400">{user.userId}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#10201A] hover:bg-red-500/20 text-xs text-slate-300 hover:text-red-200 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Sticky Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-[#060D0B]/95 backdrop-blur-md border-b border-[#1A2F27] px-2.5 sm:px-4 lg:px-8 flex items-center justify-between gap-1.5 sm:gap-4">
          <div className="min-w-0 flex items-center gap-2">
            <span className="hidden sm:inline lg:hidden font-display text-sm sm:text-base font-semibold text-[#F5C451] whitespace-nowrap truncate">
              Al Barakah
            </span>
            <span className="hidden lg:inline font-display text-base font-semibold text-white whitespace-nowrap shrink-0">
              {tab === 'home' && (isUrdu ? 'ممبر ڈیش بورڈ' : 'Member Dashboard')}
              {tab === 'plans' && (isUrdu ? '20 VIP پلانز (PKR 300 تا 150,000)' : '20 VIP Plans (PKR 300 – 150,000)')}
              {tab === 'wallet' && (isUrdu ? 'والٹ، ڈپازٹ اور ودڈرا' : 'Wallet, Deposit & Withdrawals')}
              {tab === 'history' && (isUrdu ? 'لین دین اور ہسٹری' : 'Ledger & History')}
              {tab === 'profile' && (isUrdu ? 'پروفائل اور ریفرل' : 'Profile & Referrals')}
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-auto sm:ml-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => {
                setShowNotifDrawer((v) => !v);
                setShowMoreMenu(false);
                loadAll();
              }}
              aria-label={`Notifications${dashboard.unreadNotifications > 0 ? ` (${dashboard.unreadNotifications} unread)` : ''}`}
              className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0F1D18] border border-[#1E362E] flex items-center justify-center text-slate-200 hover:text-[#F5C451] hover:border-[#F5C451]/40 transition-colors shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {dashboard.unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#F5C451] text-[#08120F] text-[9px] font-bold flex items-center justify-center shadow-sm">
                  {dashboard.unreadNotifications > 99 ? '99+' : dashboard.unreadNotifications}
                </span>
              )}
            </button>
            {onOpenAdminPanel && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="inline-flex items-center gap-1 rounded-md bg-[#0F1D18] hover:bg-[#F5C451]/15 border border-[#F5C451]/45 px-2 sm:px-2.5 h-7 text-[10px] sm:text-[11px] font-semibold text-[#F5C451] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <KeyRound className="w-3 h-3 shrink-0" />
                <span>{isUrdu ? 'ایڈمن پینل' : 'Admin Panel'}</span>
              </button>
            )}
            <LangToggle />
            <span className="text-xs font-mono-num text-emerald-400 hidden xl:inline">{user.userId}</span>

            {/* Top Three-Dot Menu housing remaining account history & support sections */}
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setShowMoreMenu((v) => !v)}
                aria-label="Account & History Menu"
                aria-expanded={showMoreMenu}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0F1D18] border border-[#1E362E] flex items-center justify-center text-[#F5C451] hover:bg-[#162A22] transition-colors cursor-pointer shrink-0"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {showMoreMenu && (
                <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-[#0B1612] border border-[#1E362E] shadow-[0_20px_50px_rgba(0,0,0,0.7)] py-1.5 z-50">
                  <div className="px-3.5 py-2 border-b border-[#1E362E]">
                    <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
                    <div className="text-[11px] font-mono-num text-[#F5C451]">{user.userId}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchTab('profile')}
                    className="w-full px-3.5 py-2.5 text-left text-xs text-slate-200 hover:bg-white/[0.06] hover:text-[#F5C451] flex items-center gap-2.5 transition-colors"
                  >
                    <UserIcon className="w-4 h-4 text-[#F5C451] shrink-0" />
                    <span>{isUrdu ? 'پروفائل' : 'Profile'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openHistorySection('withdrawals')}
                    className="w-full px-3.5 py-2.5 text-left text-xs text-slate-200 hover:bg-white/[0.06] hover:text-[#F5C451] flex items-center gap-2.5 transition-colors"
                  >
                    <ArrowUpRight className="w-4 h-4 text-[#F5C451] shrink-0" />
                    <span>{isUrdu ? 'ودڈرا ہسٹری' : 'Withdrawal History'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openHistorySection('deposits')}
                    className="w-full px-3.5 py-2.5 text-left text-xs text-slate-200 hover:bg-white/[0.06] hover:text-[#F5C451] flex items-center gap-2.5 transition-colors"
                  >
                    <ArrowDownLeft className="w-4 h-4 text-[#F5C451] shrink-0" />
                    <span>{isUrdu ? 'ڈپازٹ ہسٹری' : 'Deposit History'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openHistorySection('plans')}
                    className="w-full px-3.5 py-2.5 text-left text-xs text-slate-200 hover:bg-white/[0.06] hover:text-[#F5C451] flex items-center gap-2.5 transition-colors"
                  >
                    <Crown className="w-4 h-4 text-[#F5C451] shrink-0" />
                    <span>{isUrdu ? 'VIP پلان ہسٹری' : 'VIP Plan History'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setSupportOpenCount((c) => c + 1);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs text-slate-200 hover:bg-white/[0.06] hover:text-red-300 flex items-center gap-2.5 transition-colors"
                  >
                    <Headphones className="w-4 h-4 text-red-400 shrink-0" />
                    <span>{isUrdu ? 'کسٹمر سپورٹ' : 'Customer Support'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 lg:px-8 py-6 pb-28 lg:pb-12 space-y-6">
          {tab === 'home' && (
            <>
              {/* 1. Welcome Banner */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-emerald-400 font-mono-num">
                    {user.userId} · Referral Code: {user.referralCode}
                  </p>
                  <h1 className={`font-display text-xl sm:text-3xl font-semibold text-white mt-1 leading-snug ${isUrdu ? 'font-urdu text-right' : ''}`} dir={isUrdu ? 'rtl' : 'ltr'}>
                    {isUrdu
                      ? `خوش آمدید ${user.fullName}، البرکہ انویسٹمنٹ میں۔`
                      : `Welcome ${user.fullName} to Al Barakah Investment.`}
                  </h1>
                </div>
              </div>

              {/* 2. Wallet Balance (Prominent Highlight Card) */}
              <div className="glass-gold rounded-3xl p-6 sm:p-7 border border-[#F5C451]/35 shadow-[0_18px_45px_rgba(0,0,0,0.45)] flex flex-col justify-between gap-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5C451]/15 border border-[#F5C451]/30 text-xs text-[#F5C451] font-semibold tracking-wide">
                      <Wallet className="w-3.5 h-3.5" />
                      {isUrdu ? 'دستیاب والٹ بیلنس' : 'Wallet Balance'}
                    </div>
                    <div className="font-mono-num text-3xl sm:text-5xl font-bold text-white tracking-tight mt-2.5">
                      {formatPkr(user.walletBalance)}
                    </div>
                    <div className="text-xs text-slate-300 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Reserved: <span className="font-mono-num text-slate-100 font-medium">{formatPkr(user.reservedBalance)}</span>
                      </span>
                      {withdrawalCooldown?.hasPending ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                          <Clock className="w-3 h-3" /> Pending withdrawal awaiting approval
                        </span>
                      ) : isWithdrawalCooldownActive && withdrawalCooldown?.unlockTimeMs ? (
                        <span className="inline-flex items-center gap-1 font-mono-num text-[#F5C451] font-medium">
                          <Clock className="w-3 h-3" /> Next withdrawal in {formatCountdownHms(withdrawalCooldown.unlockTimeMs, nowMs)}
                        </span>
                      ) : withdrawalGate && !withdrawalGate.canWithdrawByReferralRule ? (
                        <span className="inline-flex items-center gap-1 text-[#F5C451] font-medium">
                          After {withdrawalGate.freeLimit} withdrawals: 1 new VIP 1 referral required
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openWalletMode('deposit')}
                    className="px-5 py-2.5 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] text-[#08120F] text-xs font-bold shadow-[0_6px_18px_rgba(245,196,81,0.28)] whitespace-nowrap cursor-pointer transition-colors"
                  >
                    Open Wallet
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-white/10">
                  <div>
                    <div className="text-[11px] text-slate-400">Total Investment</div>
                    <div className="font-mono-num text-sm sm:text-base font-semibold text-white mt-0.5">
                      {formatPkr(user.totalInvestment)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Total Earnings</div>
                    <div className="font-mono-num text-sm sm:text-base font-semibold text-[#F5C451] mt-0.5">
                      {formatPkr(totalEarnings)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Referral Bonus</div>
                    <div className="font-mono-num text-sm sm:text-base font-semibold text-emerald-400 mt-0.5">
                      {formatPkr(user.totalReferralCommission)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Total Withdrawn</div>
                    <div className="font-mono-num text-sm sm:text-base font-semibold text-white mt-0.5">
                      {formatPkr(user.totalWithdrawn)}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Four Prominent Gold-Styled Quick Action Buttons */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  {
                    key: 'deposit',
                    label: isUrdu ? 'ڈپازٹ' : 'Deposit',
                    sub: `${formatPkr(config.minDeposit)} – ${formatPkr(config.maxDeposit)}`,
                    icon: ArrowDownLeft,
                    onClick: () => openWalletMode('deposit'),
                  },
                  {
                    key: 'withdraw',
                    label: isUrdu ? 'ودڈرا' : 'Withdraw',
                    sub: `${formatPkr(config.minWithdrawal)} – ${formatPkr(config.maxDailyWithdrawal)}`,
                    icon: ArrowUpRight,
                    onClick: () => openWalletMode('withdraw'),
                  },
                  {
                    key: 'plans',
                    label: isUrdu ? 'VIP پلانز' : 'VIP Plans',
                    sub: isUrdu ? '20 دستیاب پلانز' : '20 Active Tiers',
                    icon: Crown,
                    onClick: () => switchTab('plans'),
                  },
                  {
                    key: 'history',
                    label: isUrdu ? 'ٹرانزیکشن ہسٹری' : 'Transaction History',
                    sub: isUrdu ? 'مکمل لیجر ریکارڈ' : 'Full Wallet Ledger',
                    icon: History,
                    onClick: () => openHistorySection('transactions'),
                  },
                ].map((btn) => {
                  const Icon = btn.icon;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={btn.onClick}
                      className="group rounded-2xl bg-gradient-to-br from-[#F7CE68] via-[#E5B83B] to-[#C89B22] hover:from-[#FDE68A] hover:to-[#D4AF37] active:scale-[0.99] text-[#08120F] px-4 py-3.5 sm:py-4 shadow-[0_8px_24px_rgba(212,175,55,0.28)] border border-[#FDE68A]/50 flex items-center gap-3 text-left transition-all cursor-pointer"
                    >
                      <span className="w-10 h-10 rounded-xl bg-[#08120F]/15 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-[#08120F]" strokeWidth={2.2} />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-display text-sm sm:text-base font-bold leading-tight truncate">
                          {btn.label}
                        </span>
                        <span className="block font-mono-num text-[10px] sm:text-[11px] font-semibold text-[#08120F]/80 mt-0.5 truncate">
                          {btn.sub}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 4. Daily Advertising Tasks Section */}
              <section className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg sm:text-xl font-semibold text-white">
                      {isUrdu ? 'روزانہ اشتہاری ٹاسکس' : 'Daily Advertising Tasks'}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isUrdu
                        ? 'مکمل کیے گئے اشتہارات، بقیہ ٹاسکس، آج کی کمائی اور کل اشتہاری انعامات۔'
                        : 'Daily sponsor task progress, remaining views, and ad reward earnings.'}
                    </p>
                  </div>
                  <div className="text-xs text-slate-300 font-mono-num">
                    {dailyAdStats.dateKey} · Pool:{' '}
                    <span className="text-[#F5C451]">{formatPkr(config.adRevenuePoolBalance)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="glass-panel rounded-2xl p-4">
                    <div className="text-[11px] text-slate-400">Completed Today</div>
                    <div className="font-mono-num text-xl font-semibold text-emerald-400 mt-1">
                      {dailyAdStats.completedToday} / {dailyAdStats.dailyLimit}
                    </div>
                  </div>
                  <div className="glass-panel rounded-2xl p-4">
                    <div className="text-[11px] text-slate-400">Remaining Today</div>
                    <div className="font-mono-num text-xl font-semibold text-white mt-1">
                      {dailyAdStats.remainingToday}
                    </div>
                  </div>
                  <div className="glass-panel rounded-2xl p-4">
                    <div className="text-[11px] text-slate-400">Earned Today</div>
                    <div className="font-mono-num text-xl font-semibold text-[#F5C451] mt-1">
                      {formatPkr(dailyAdStats.earnedToday)}
                    </div>
                  </div>
                  <div className="glass-panel rounded-2xl p-4">
                    <div className="text-[11px] text-slate-400">Total Ad Rewards</div>
                    <div className="font-mono-num text-xl font-semibold text-white mt-1">
                      {formatPkr(user.totalAdRewards)}
                    </div>
                  </div>
                </div>
              </section>

              {/* 5. Overview & Daily Ads Tab Switcher */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0E1B17] border border-[#1E362E] w-fit shrink-0">
                  <button
                    type="button"
                    onClick={() => setHomeSubTab('overview')}
                    className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      homeSubTab === 'overview' ? 'bg-[#10B981] text-[#04120D]' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {isUrdu ? 'جائزہ' : 'Overview'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHomeSubTab('ads')}
                    className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      homeSubTab === 'ads' ? 'bg-[#10B981] text-[#04120D]' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <PlaySquare className="w-3.5 h-3.5" />
                    {isUrdu ? `روزانہ اشتہارات (${dailyAdStats.remainingToday})` : `Daily Ads (${dailyAdStats.remainingToday} left)`}
                  </button>
                </div>
              </div>

              {homeSubTab === 'overview' ? (
                <>
                  {/* Active VIP Summary + Quick Referral Strip */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className="glass-panel rounded-3xl p-6 flex flex-col justify-between gap-4">
                      <div>
                        <div className="text-xs text-slate-400">Active VIP Plan</div>
                        {activePlan ? (
                          <>
                            <h2 className="font-display text-xl font-semibold text-[#F5C451] mt-1">
                              {activePlan.planName}
                            </h2>
                            <div className="mt-3 space-y-1.5 text-xs text-slate-300">
                              <div className="flex justify-between">
                                <span>Daily Ads Completed</span>
                                <span className="font-mono-num text-emerald-400">
                                  {dailyAdStats.completedToday} / {dailyAdStats.dailyLimit}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Projected Daily</span>
                                <span className="font-mono-num text-white">{formatPkr(activePlan.dailyReward)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>{activePlan.durationDays}-Day Total Return</span>
                                <span className="font-mono-num text-[#F5C451]">{formatPkr(activePlan.totalProjectedReward)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Expires</span>
                                <span className="font-mono-num text-slate-400">
                                  {new Date(activePlan.expiresAt).toLocaleDateString()}
                                </span>
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <h2 className="font-display text-lg font-semibold text-white mt-1">No Active Plan</h2>
                            <p className="text-xs text-slate-400 mt-1">
                              Choose from 20 VIP tiers starting at PKR 300 to unlock daily advertising tasks.
                            </p>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => (activePlan ? setHomeSubTab('ads') : setTab('plans'))}
                        className="w-full h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120D] font-semibold text-xs transition-colors cursor-pointer"
                      >
                        {activePlan ? 'Complete Today’s Ads' : 'Select VIP Plan'}
                      </button>
                    </div>

                    {/* Quick Referral Strip */}
                    <div className="glass-panel rounded-3xl p-6 lg:col-span-2 flex flex-col justify-between gap-4">
                      <div>
                        <div className="text-xs text-[#F5C451] font-medium">
                          {isUrdu
                            ? 'ریفرل کمیشن: 5% یکمشت (PKR 300–600) · 3% یکمشت + 2% روزانہ (PKR 1,000–150,000)'
                            : 'Referral Commission: 5% One-Time (PKR 300–600) · 3% + 2% Daily (PKR 1,000–150,000)'}
                        </div>
                        <h3 className="font-display text-lg font-semibold text-white mt-1">
                          {isUrdu ? 'اپنا ریفرل نیٹ ورک بڑھائیں' : 'Grow Your Referral Team'}
                        </h3>
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                          {isUrdu
                            ? `نئے ممبرز کے ساتھ اپنا کوڈ شیئر کریں۔ PKR 300 و 600 پر 5% یکمشت، اور PKR 1,000+ پلانز پر 3% یکمشت اور اشتہاری انعامات پر 2% روزانہ کمیشن (${dashboard.referralCount} مدعو کردہ)۔`
                            : `Share your referral code with new members. Earn 5% one-time on PKR 300–600 plans, or 3% one-time plus 2% daily on credited ad rewards for PKR 1,000–150,000 plans (${dashboard.referralCount} invited).`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1E362E]">
                        <div className="text-xs text-slate-400">
                          {isUrdu ? 'مدعو کردہ ممبرز:' : 'Invited Members:'}{' '}
                          <span className="font-mono-num text-white font-semibold">{dashboard.referralCount}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-4 py-2.5 rounded-xl bg-[#08120F] border border-[#1E362E] font-mono-num text-sm font-semibold text-white">
                            {user.referralCode}
                          </span>
                          <button
                            type="button"
                            onClick={copyReferral}
                            className="h-10 px-4 rounded-xl bg-[#142620] hover:bg-[#1E362E] text-xs font-medium text-emerald-400 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedRef ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedRef ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Recent Activity Snapshot */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <section className="glass-panel rounded-2xl p-5">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-display text-base font-semibold text-white">Recent Deposits</h3>
                        <button type="button" onClick={() => setTab('wallet')} className="text-xs text-emerald-400 hover:underline">
                          View All
                        </button>
                      </div>
                      {deposits.length === 0 ? (
                        <p className="text-xs text-slate-400 py-2">No deposits submitted yet.</p>
                      ) : (
                        <div className="divide-y divide-[#1E362E]">
                          {deposits.slice(0, 4).map((d) => (
                            <div key={d.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <div className="text-slate-100 font-medium truncate">{d.planName}</div>
                                <div className="font-mono-num text-[11px] text-slate-400">
                                  {d.paymentMethod} · {formatDateTime(d.createdAt)}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono-num text-white">{formatPkr(d.amount)}</div>
                                <div
                                  className={`text-[11px] font-semibold ${
                                    d.status === 'approved'
                                      ? 'text-[#F5C451]'
                                      : d.status === 'pending'
                                        ? 'text-emerald-400'
                                        : 'text-red-400'
                                  }`}
                                >
                                  {d.status === 'approved' ? 'SUCCESS' : d.status === 'pending' ? 'Pending' : 'Rejected'}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="glass-panel rounded-2xl p-5">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <h3 className="font-display text-base font-semibold text-white">Recent Notifications</h3>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {isUrdu ? '12 گھنٹے بعد خودکار خاتمہ' : 'Auto-purged after 12 hours'}
                          </p>
                        </div>
                        {dashboard.unreadNotifications > 0 && (
                          <button type="button" onClick={markAllRead} className="text-xs text-[#F5C451] hover:underline">
                            Mark all read
                          </button>
                        )}
                      </div>
                      {notifications.length === 0 ? (
                        <p className="text-xs text-slate-400 py-2">No notifications yet.</p>
                      ) : (
                        <div className="divide-y divide-[#1E362E]">
                          {notifications.slice(0, 4).map((n) => {
                            const remainingMs = 12 * 60 * 60 * 1000 - (Date.now() - new Date(n.createdAt).getTime());
                            const hours = Math.floor(remainingMs / (60 * 60 * 1000));
                            const mins = Math.max(1, Math.ceil((remainingMs % (60 * 60 * 1000)) / (60 * 1000)));
                            const expiryLabel = remainingMs <= 0 ? 'Purged' : hours > 0 ? `${hours}h left` : `${mins}m left`;
                            return (
                              <div key={n.id} className="py-2.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className={`font-medium ${n.read ? 'text-slate-300' : 'text-white'}`}>{n.title}</span>
                                  <span className="font-mono-num text-[10px] text-[#F5C451]/80 shrink-0">
                                    {expiryLabel}
                                  </span>
                                </div>
                                <p className="text-slate-400 mt-0.5 leading-relaxed">{n.message}</p>
                                <div className="font-mono-num text-[10px] text-slate-500 mt-1">{formatDateTime(n.createdAt)}</div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                </>
              ) : (
                <UserAdsPanel token={token} onGoToPlans={() => setTab('plans')} onUpdated={loadAll} hideTopMetrics />
              )}
            </>
          )}

          {tab === 'plans' && (
            <UserVipPlans
              token={token}
              config={config}
              plans={plans}
              walletBalance={user.walletBalance}
              investmentHistory={investmentHistory}
              onUpdated={loadAll}
            />
          )}

          {tab === 'wallet' && (
            <UserWalletView
              token={token}
              config={config}
              plans={plans}
              dashboard={dashboard}
              initialMode={walletInitialMode}
              modeNonce={walletModeNonce}
              onUpdated={loadAll}
              onGoToPlans={() => switchTab('plans')}
            />
          )}

          {tab === 'history' && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2">
                {[
                  { key: 'transactions', label: `Wallet Ledger (${transactions.length})` },
                  { key: 'deposits', label: `Deposits (${deposits.length})` },
                  { key: 'withdrawals', label: `Withdrawals (${withdrawals.length})` },
                  { key: 'plans', label: `VIP Plans (${investmentHistory.length})` },
                  { key: 'referrals', label: `Referrals (${referrals.length})` },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setHistoryFilter(f.key as typeof historyFilter)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap ${
                      historyFilter === f.key
                        ? 'bg-[#10B981] text-[#04120D]'
                        : 'bg-[#0F1D18] border border-[#1E362E] text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <section className="glass-panel rounded-2xl p-5 overflow-x-auto">
                {historyFilter === 'transactions' && (
                  transactions.length === 0 ? (
                    <p className="text-xs text-slate-400">No wallet transactions recorded yet.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="text-slate-400 border-b border-[#1E362E]">
                        <tr>
                          <th className="py-2 pr-4 font-medium">Description</th>
                          <th className="py-2 pr-4 font-medium">Type / Status</th>
                          <th className="py-2 pr-4 font-medium text-right">Amount</th>
                          <th className="py-2 pr-4 font-medium text-right">Balance After</th>
                          <th className="py-2 font-medium">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E362E]/70">
                        {transactions.map((t) => (
                          <tr key={t.id}>
                            <td className="py-3 pr-4 text-slate-100">{t.description}</td>
                            <td className="py-3 pr-4 whitespace-nowrap text-slate-400">
                              {t.type.replace(/_/g, ' ')}
                            </td>
                            <td className={`py-3 pr-4 font-mono-num text-right whitespace-nowrap ${t.direction === 'credit' ? 'text-emerald-400' : 'text-amber-300'}`}>
                              {t.direction === 'credit' ? '+' : '-'}{formatPkr(t.amount)}
                            </td>
                            <td className="py-3 pr-4 font-mono-num text-right text-slate-200 whitespace-nowrap">
                              {formatPkr(t.balanceAfter)}
                            </td>
                            <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(t.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}

                {historyFilter === 'deposits' && (
                  deposits.length === 0 ? (
                    <p className="text-xs text-slate-400">No deposits found.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="text-slate-400 border-b border-[#1E362E]">
                        <tr>
                          <th className="py-2 pr-4">Plan</th>
                          <th className="py-2 pr-4">TID</th>
                          <th className="py-2 pr-4 text-right">Amount</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E362E]/70">
                        {deposits.map((d) => (
                          <tr key={d.id}>
                            <td className="py-3 pr-4 text-slate-100">{d.planName}</td>
                            <td className="py-3 pr-4 font-mono-num text-slate-300">{d.transactionId}</td>
                            <td className="py-3 pr-4 font-mono-num text-right text-white">{formatPkr(d.amount)}</td>
                            <td className={`py-3 pr-4 font-semibold ${d.status === 'approved' ? 'text-[#F5C451]' : d.status === 'pending' ? 'text-emerald-400' : 'text-red-400'}`}>
                              {d.status === 'approved' ? 'SUCCESS' : d.status === 'pending' ? 'Pending' : 'Rejected'}
                            </td>
                            <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(d.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}

                {historyFilter === 'withdrawals' && (
                  withdrawals.length === 0 ? (
                    <p className="text-xs text-slate-400">No withdrawals found.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="text-slate-400 border-b border-[#1E362E]">
                        <tr>
                          <th className="py-2 pr-4">Account</th>
                          <th className="py-2 pr-4 text-right">Amount</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E362E]/70">
                        {withdrawals.map((w) => (
                          <tr key={w.id}>
                            <td className="py-3 pr-4 text-slate-200">{w.paymentMethod} · {w.mobileAccountNumber}</td>
                            <td className="py-3 pr-4 font-mono-num text-right text-white">{formatPkr(w.amount)}</td>
                            <td className={`py-3 pr-4 font-medium ${w.status === 'approved' ? 'text-[#F5C451]' : w.status === 'pending' ? 'text-emerald-400' : 'text-red-400'}`}>
                              {w.status}
                            </td>
                            <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(w.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}

                {historyFilter === 'plans' && (
                  investmentHistory.length === 0 ? (
                    <p className="text-xs text-slate-400">No VIP plans activated yet.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="text-slate-400 border-b border-[#1E362E]">
                        <tr>
                          <th className="py-2 pr-4">Plan</th>
                          <th className="py-2 pr-4 text-right">Invested</th>
                          <th className="py-2 pr-4 text-right">Earned</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Expires</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E362E]/70">
                        {investmentHistory.map((inv) => (
                          <tr key={inv.id}>
                            <td className="py-3 pr-4 text-slate-100 font-medium">{inv.planName}</td>
                            <td className="py-3 pr-4 font-mono-num text-right text-white">{formatPkr(inv.amount)}</td>
                            <td className="py-3 pr-4 font-mono-num text-right text-emerald-400">{formatPkr(inv.totalEarned)}</td>
                            <td className={`py-3 pr-4 font-medium ${inv.status === 'active' ? 'text-[#F5C451]' : 'text-slate-400'}`}>
                              {inv.status}
                            </td>
                            <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(inv.expiresAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}

                {historyFilter === 'referrals' && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-white mb-3">
                        Invited Team Members ({dashboard.referredUsers.length})
                      </h3>
                      {dashboard.referredUsers.length === 0 ? (
                        <p className="text-xs text-slate-400">No invited members yet. Share your referral code to build your team.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs min-w-[500px]">
                            <thead className="text-slate-400 border-b border-[#1E362E]">
                              <tr>
                                <th className="py-2 pr-4">Full Name</th>
                                <th className="py-2 pr-4">Mobile Number (Masked)</th>
                                <th className="py-2 pr-4">User ID</th>
                                <th className="py-2 pr-4 text-right">Total Investment</th>
                                <th className="py-2">Joined</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1E362E]/70">
                              {dashboard.referredUsers.map((u) => (
                                <tr key={u.userId}>
                                  <td className="py-3 pr-4 text-slate-100 font-medium">{u.fullName}</td>
                                  <td className="py-3 pr-4 font-mono-num text-slate-300">{maskMobileNumber(u.mobileNumber)}</td>
                                  <td className="py-3 pr-4 font-mono-num text-[#F5C451]">{u.userId}</td>
                                  <td className="py-3 pr-4 font-mono-num text-right text-emerald-400">{formatPkr(u.totalInvestment)}</td>
                                  <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(u.createdAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="font-display text-sm font-semibold text-white mb-3">
                        Referral Commission History ({referrals.length})
                      </h3>
                      {referrals.length === 0 ? (
                        <p className="text-xs text-slate-400">No referral commissions earned yet.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs min-w-[500px]">
                            <thead className="text-slate-400 border-b border-[#1E362E]">
                              <tr>
                                <th className="py-2 pr-4">Referred Member</th>
                                <th className="py-2 pr-4">Plan Purchased</th>
                                <th className="py-2 pr-4">Type</th>
                                <th className="py-2 pr-4 text-right">Commission</th>
                                <th className="py-2">Timestamp</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1E362E]/70">
                              {referrals.map((r) => {
                                const isDaily = r.commissionType === 'daily_ad_reward';
                                const pct = Math.round(r.commissionRate * 100);
                                return (
                                  <tr key={r.id}>
                                    <td className="py-3 pr-4 text-slate-100">
                                      {r.referredUserName} · <span className="font-mono-num text-slate-400">{r.referredUserId}</span>
                                    </td>
                                    <td className="py-3 pr-4 text-slate-300">{r.planName} ({formatPkr(r.planAmount)})</td>
                                    <td className={`py-3 pr-4 font-medium whitespace-nowrap ${isDaily ? 'text-[#F5C451]' : 'text-emerald-300'}`}>
                                      {isDaily ? `Daily (${pct}%)` : `5% Bonus`}
                                    </td>
                                    <td className="py-3 pr-4 font-mono-num text-right text-emerald-400">
                                      +{formatPkr(r.commissionAmount)}
                                    </td>
                                    <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'profile' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="glass-panel rounded-2xl p-6 space-y-4">
                <div>
                  <h2 className="font-display text-xl font-semibold text-white">{user.fullName}</h2>
                  <p className="font-mono-num text-xs text-emerald-400 mt-0.5">
                    User ID: {user.userId} · Mobile: {user.mobileNumber}
                  </p>
                </div>
                <dl className="divide-y divide-[#1E362E] text-xs">
                  <div className="py-2.5 flex justify-between">
                    <dt className="text-slate-400">Account Status</dt>
                    <dd className="text-emerald-400 font-medium capitalize">{user.status}</dd>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <dt className="text-slate-400">Referral Code</dt>
                    <dd className="font-mono-num text-[#F5C451]">{user.referralCode}</dd>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <dt className="text-slate-400">Invited Members</dt>
                    <dd className="font-mono-num text-white">{dashboard.referralCount}</dd>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <dt className="text-slate-400">Total Withdrawn</dt>
                    <dd className="font-mono-num text-white">{formatPkr(user.totalWithdrawn)}</dd>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <dt className="text-slate-400">Approved Withdrawals</dt>
                    <dd className="font-mono-num text-[#F5C451]">
                      {withdrawalGate?.completedWithdrawals ?? 0}
                      {withdrawalGate?.referralRequired && (
                        <span className="ml-1.5 text-[11px] text-slate-300">
                          ({withdrawalGate.referralUnlocked ? '1 unlocked via VIP ref' : 'VIP 1 ref needed'})
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <dt className="text-slate-400">Registered</dt>
                    <dd className="font-mono-num text-slate-300">{formatDateTime(user.createdAt)}</dd>
                  </div>
                </dl>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full h-11 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </section>

              <section className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-white">Notifications</h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {isUrdu
                        ? 'تمام اطلاعات موصول ہونے کے 12 گھنٹے بعد خودکار طور پر حذف ہو جاتی ہیں۔'
                        : 'All notifications are automatically purged 12 hours after being received.'}
                    </p>
                  </div>
                  {dashboard.unreadNotifications > 0 && (
                    <button type="button" onClick={markAllRead} className="text-xs text-[#F5C451] hover:underline">
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-[#1E362E]">
                  {notifications.length === 0 ? (
                    <div className="py-8 text-center space-y-2">
                      <Bell className="w-7 h-7 text-slate-500 mx-auto" />
                      <p className="text-xs font-medium text-slate-300">
                        {isUrdu ? 'ابھی تک کوئی اطلاع نہیں ہے۔' : 'No notifications yet'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {isUrdu
                          ? 'ڈپازٹ اور ودڈرا کی منظوری کی اطلاعات یہاں نظر آئیں گی۔'
                          : 'Deposit and withdrawal approvals will appear here.'}
                      </p>
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const remainingMs = 12 * 60 * 60 * 1000 - (Date.now() - new Date(n.createdAt).getTime());
                      const hours = Math.floor(remainingMs / (60 * 60 * 1000));
                      const mins = Math.max(1, Math.ceil((remainingMs % (60 * 60 * 1000)) / (60 * 1000)));
                      const expiryLabel = remainingMs <= 0 ? 'Purged' : hours > 0 ? `Expires in ${hours}h ${mins}m` : `Expires in ${mins}m`;
                      return (
                        <div key={n.id} className={`py-3 text-xs ${n.read ? '' : 'bg-[#F5C451]/[0.04] px-2 -mx-2 rounded-lg'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className={`font-medium flex items-center gap-1.5 ${n.read ? 'text-slate-300' : 'text-white'}`}>
                              {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#F5C451] shrink-0" />}
                              <span>{n.title}</span>
                            </div>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={() => markOneRead(n.id)}
                                className="text-[10px] text-[#F5C451] hover:underline shrink-0 cursor-pointer"
                              >
                                {isUrdu ? 'پڑھا گیا' : 'Mark read'}
                              </button>
                            )}
                          </div>
                          <p className="text-slate-400 mt-0.5 leading-relaxed">{n.message}</p>
                          <div className="flex items-center justify-between font-mono-num text-[10px] text-slate-500 mt-1">
                            <span>{formatDateTime(n.createdAt)}</span>
                            <span className="text-[#F5C451]/80">{expiryLabel}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>
          )}
        </main>

        {/* Mobile Fixed Bottom Navigation: Home | VIP Plans | Wallet | History | Profile */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-[#08120F]/95 backdrop-blur-md border-t border-[#1A2F27] grid grid-cols-5 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchTab(item.key)}
                className={`flex flex-col items-center justify-center min-h-[44px] transition-colors ${
                  active ? 'text-[#F5C451]' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium mt-1 whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Notifications Popover Drawer */}
      {showNotifDrawer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={() => setShowNotifDrawer(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm h-full bg-[#0A1411] border-l border-[#1E362E] p-5 flex flex-col"
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#1E362E]">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-lg font-semibold text-white">
                    {isUrdu ? 'اطلاعات' : 'Notifications'}
                  </h3>
                  {dashboard.unreadNotifications > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F5C451]/15 text-[#F5C451] text-[10px] font-semibold font-mono-num">
                      {dashboard.unreadNotifications} new
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {isUrdu ? '12 گھنٹے بعد خودکار خاتمہ' : 'Auto-purged after 12 hours'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {dashboard.unreadNotifications > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-xs text-[#F5C451] hover:underline cursor-pointer"
                  >
                    {isUrdu ? 'سب پڑھا گیا' : 'Mark all read'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNotifDrawer(false)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  {isUrdu ? 'بند کریں' : 'Close'}
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#1E362E] mt-2">
              {notifications.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4 gap-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-[#0F1D18] border border-[#1E362E] flex items-center justify-center text-slate-500">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-medium text-slate-200">
                    {isUrdu ? 'کوئی نئی اطلاع نہیں' : 'No notifications yet'}
                  </div>
                  <p className="text-xs text-slate-400 max-w-[240px] leading-relaxed">
                    {isUrdu
                      ? 'جب آپ کا ڈپازٹ یا ودڈرا منظور ہو گا تو آپ کو یہاں فوری اطلاع ملے گی۔'
                      : 'You will automatically receive alerts here when your deposits or withdrawals are approved.'}
                  </p>
                </div>
              ) : (
                notifications.map((n) => {
                  const remainingMs = 12 * 60 * 60 * 1000 - (Date.now() - new Date(n.createdAt).getTime());
                  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
                  const mins = Math.max(1, Math.ceil((remainingMs % (60 * 60 * 1000)) / (60 * 1000)));
                  const expiryLabel = remainingMs <= 0 ? 'Purged' : hours > 0 ? `Expires in ${hours}h ${mins}m` : `Expires in ${mins}m`;
                  return (
                    <div
                      key={n.id}
                      className={`py-3 px-2 -mx-2 rounded-lg text-xs transition-colors ${
                        n.read ? '' : 'bg-[#F5C451]/[0.05]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className={`font-semibold flex items-center gap-1.5 ${n.read ? 'text-slate-300' : 'text-white'}`}>
                          {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#F5C451] shrink-0" />}
                          <span>{n.title}</span>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => markOneRead(n.id)}
                            className="text-[10px] font-medium text-[#F5C451] hover:underline shrink-0 cursor-pointer"
                          >
                            {isUrdu ? 'پڑھا گیا' : 'Mark read'}
                          </button>
                        )}
                      </div>
                      <p className="text-slate-300 mt-1 leading-relaxed">{n.message}</p>
                      <div className="flex items-center justify-between font-mono-num text-[10px] text-slate-500 mt-1.5">
                        <span>{formatDateTime(n.createdAt)}</span>
                        <span className="text-[#F5C451]/80">{expiryLabel}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fixed Red Circular Customer Support Icon on Bottom Right */}
      <SupportWidget
        token={token}
        user={user}
        initialOnline={config.supportOnline}
        initialStatusNote={config.supportStatusNote}
        openRequestCount={supportOpenCount}
      />
    </div>
  );
}
