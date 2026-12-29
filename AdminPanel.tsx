import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Clock,
  Crown,
  FileText,
  Headphones,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PlaySquare,
  Search,
  Settings,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AdminAlertSettings,
  AdminOverviewPayload,
  AdminPublic,
  AdminUserProfilePayload,
  DateFilterRange,
  DepositRecord,
  RealtimeAdminAlert,
  UserPublic,
  WithdrawalRecord,
} from '../shared/types.ts';
import { apiRequest, formatDateTime, formatElapsed, formatPkr, screenshotUrl } from '../lib/api.ts';
import { playAlertChime, showBrowserNotification, setupAdminWebPush } from '../lib/adminAlerts.ts';
import { LangToggle, useLang } from '../lib/i18n.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import {
  AdminAdsRevenueTab,
  AdminBroadcastTab,
  AdminPlansTab,
  AdminReportsTab,
  AdminSettingsTab,
  AdminSupportTab,
} from './AdminOperations.tsx';

type AdminTab =
  | 'overview'
  | 'users'
  | 'deposits'
  | 'withdrawals'
  | 'plans'
  | 'ads'
  | 'broadcast'
  | 'support'
  | 'reports'
  | 'settings';

interface AdminPanelProps {
  token: string;
  admin: AdminPublic;
  onLogout: () => void;
  onConfigUpdated: () => void;
}

export function AdminPanel({ token, admin, onLogout, onConfigUpdated }: AdminPanelProps) {
  const { isUrdu } = useLang();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  // Overview state
  const [range, setRange] = useState<DateFilterRange>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);

  // Users search & profile
  const [userQuery, setUserQuery] = useState('');
  const [usersList, setUsersList] = useState<UserPublic[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<AdminUserProfilePayload | null>(null);

  // Queues
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [depositFilter, setDepositFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [withdrawalFilter, setWithdrawalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const flashNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
  };
  const flashError = (msg: string) => {
    setNotice(null);
    setError(msg);
  };

  const loadOverview = useCallback(async () => {
    const qs = new URLSearchParams({ range });
    if (range === 'custom' && customFrom) qs.set('from', customFrom);
    if (range === 'custom' && customTo) qs.set('to', customTo);
    const res = await apiRequest<AdminOverviewPayload>(`/api/admin/overview?${qs.toString()}`, { token });
    setOverview(res);
  }, [token, range, customFrom, customTo]);

  const loadUsers = useCallback(async (q = userQuery) => {
    const res = await apiRequest<{ users: UserPublic[] }>(`/api/admin/users?q=${encodeURIComponent(q)}`, { token });
    setUsersList(res.users);
  }, [token, userQuery]);

  const loadDeposits = useCallback(async () => {
    const res = await apiRequest<{ deposits: DepositRecord[] }>(
      `/api/admin/deposits?status=${depositFilter}`,
      { token }
    );
    setDeposits(res.deposits);
  }, [token, depositFilter]);

  const loadWithdrawals = useCallback(async () => {
    const res = await apiRequest<{ withdrawals: WithdrawalRecord[] }>(
      `/api/admin/withdrawals?status=${withdrawalFilter}`,
      { token }
    );
    setWithdrawals(res.withdrawals);
  }, [token, withdrawalFilter]);

  useEffect(() => {
    if (tab === 'overview') loadOverview().catch((e) => flashError(e.message));
    if (tab === 'users') loadUsers().catch((e) => flashError(e.message));
    if (tab === 'deposits') loadDeposits().catch((e) => flashError(e.message));
    if (tab === 'withdrawals') loadWithdrawals().catch((e) => flashError(e.message));
  }, [tab, loadOverview, loadUsers, loadDeposits, loadWithdrawals]);

  // Real-time alert system state (FCM Web Push + In-App Alerts)
  const [pendingDepositsCount, setPendingDepositsCount] = useState<number>(0);
  const [pendingWithdrawalsCount, setPendingWithdrawalsCount] = useState<number>(0);
  const [openSupportCount, setOpenSupportCount] = useState<number>(0);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('ab_admin_sound_enabled');
    return saved !== null ? saved === 'true' : true;
  });
  const [activeBannerAlert, setActiveBannerAlert] = useState<RealtimeAdminAlert | null>(null);

  const lastPolledRef = useRef<string>(new Date(Date.now() - 2500).toISOString());
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('ab_admin_sound_enabled', String(next));
      if (next) {
        playAlertChime();
        flashNotice('Alert chime enabled.');
      } else {
        flashNotice('Alert chime muted.');
      }
      return next;
    });
  };

  const pollAlerts = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ since: lastPolledRef.current });
      const data = await apiRequest<{
        alerts: RealtimeAdminAlert[];
        pendingDepositsCount: number;
        pendingWithdrawalsCount: number;
        openSupportCount: number;
        settings: AdminAlertSettings;
        serverTime: string;
      }>(`/api/admin/alerts/poll?${qs.toString()}`, { token });

      setPendingDepositsCount(data.pendingDepositsCount);
      setPendingWithdrawalsCount(data.pendingWithdrawalsCount);
      setOpenSupportCount(data.openSupportCount);
      lastPolledRef.current = data.serverTime;

      if (data.alerts && data.alerts.length > 0) {
        // Play chime sound if enabled in admin settings and local toggle
        if (data.settings.soundEnabled !== false && soundEnabledRef.current) {
          playAlertChime();
        }

        // Show browser Web Push notifications with vibration & deep links
        for (const alert of data.alerts) {
          showBrowserNotification(alert, (targetSection) => {
            setTab(targetSection as AdminTab);
          });
        }

        // Display the newest alert as a prominent in-app banner toast
        const latest = data.alerts[data.alerts.length - 1];
        setActiveBannerAlert(latest);

        // Auto-refresh active tab if relevant new request arrived
        if (tabRef.current === 'deposits' && data.alerts.some((a) => a.eventType === 'deposit_request')) {
          loadDeposits().catch(() => {});
        } else if (tabRef.current === 'withdrawals' && data.alerts.some((a) => a.eventType === 'withdrawal_request')) {
          loadWithdrawals().catch(() => {});
        } else if (tabRef.current === 'overview') {
          loadOverview().catch(() => {});
        }
      }
    } catch {
      // Quiet fail on poll cycle to avoid interruption
    }
  }, [token, loadDeposits, loadWithdrawals, loadOverview]);

  useEffect(() => {
    pollAlerts();
    const interval = setInterval(pollAlerts, 3500);
    return () => clearInterval(interval);
  }, [pollAlerts]);

  // Auto-dismiss floating banner toast after 8.5 seconds
  useEffect(() => {
    if (!activeBannerAlert) return;
    const timer = setTimeout(() => {
      setActiveBannerAlert(null);
    }, 8500);
    return () => clearTimeout(timer);
  }, [activeBannerAlert]);

  // Listen for SW push notification click navigation
  useEffect(() => {
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'ADMIN_NAVIGATE_SECTION' && event.data.targetSection) {
        setTab(event.data.targetSection as AdminTab);
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
    };
  }, []);

  const searchUserProfile = async (userId: string) => {
    try {
      const profile = await apiRequest<AdminUserProfilePayload>(
        `/api/admin/users/${encodeURIComponent(userId.trim())}/profile`,
        { token }
      );
      setSelectedProfile(profile);
      setError(null);
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Member not found.');
    }
  };

  const toggleUserStatus = async (u: UserPublic) => {
    try {
      const next = u.status === 'active' ? 'suspended' : 'active';
      await apiRequest(`/api/admin/users/${u.userId}/status`, {
        method: 'PATCH',
        token,
        body: { status: next },
      });
      flashNotice(`Member ${u.userId} set to ${next}.`);
      await loadUsers();
      if (selectedProfile?.user.userId === u.userId) {
        await searchUserProfile(u.userId);
      }
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Failed to update account status.');
    }
  };

  const approveDeposit = async (id: string) => {
    try {
      const res = await apiRequest<{ unlockedReferrerWithdrawal?: boolean }>(`/api/admin/deposits/${id}/approve`, {
        method: 'POST',
        token,
        body: {},
      });
      flashNotice(
        `Deposit approved (SUCCESS), VIP plan activated, and eligible referral commission paid.${
          res.unlockedReferrerWithdrawal ? ' Referrer’s next withdrawal has also been unlocked.' : ''
        }`
      );
      await loadDeposits();
      await loadOverview();
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Unable to approve deposit.');
    }
  };

  const rejectDeposit = async (id: string) => {
    try {
      await apiRequest(`/api/admin/deposits/${id}/reject`, {
        method: 'POST',
        token,
        body: { adminNote: 'Payment receipt or TID could not be verified.' },
      });
      flashNotice('Deposit marked rejected.');
      await loadDeposits();
      await loadOverview();
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Unable to reject deposit.');
    }
  };

  const approveWithdrawal = async (id: string) => {
    try {
      await apiRequest(`/api/admin/withdrawals/${id}/approve`, { method: 'POST', token, body: {} });
      flashNotice('Withdrawal approved and payout recorded.');
      await loadWithdrawals();
      await loadOverview();
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Unable to approve withdrawal.');
    }
  };

  const rejectWithdrawal = async (id: string) => {
    try {
      await apiRequest(`/api/admin/withdrawals/${id}/reject`, {
        method: 'POST',
        token,
        body: { adminNote: 'Rejected by admin; reserved balance refunded.' },
      });
      flashNotice('Withdrawal rejected and reserved amount refunded to user wallet.');
      await loadWithdrawals();
      await loadOverview();
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Unable to reject withdrawal.');
    }
  };

  const navItems: Array<{
    key: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'overview', label: isUrdu ? 'جائزہ' : 'Overview', icon: LayoutDashboard },
    { key: 'users', label: isUrdu ? 'User ID ہسٹری' : 'User Search', icon: Users },
    { key: 'deposits', label: isUrdu ? 'ڈپازٹس' : 'Deposits', icon: ArrowDownLeft, badge: pendingDepositsCount },
    { key: 'withdrawals', label: isUrdu ? 'ودڈراز' : 'Withdrawals', icon: ArrowUpRight, badge: pendingWithdrawalsCount },
    { key: 'plans', label: isUrdu ? '20 VIP پلانز' : '20 VIP Plans', icon: Crown },
    { key: 'ads', label: isUrdu ? 'اشتہارات و ریونیو' : 'Ads & Revenue', icon: PlaySquare },
    { key: 'broadcast', label: isUrdu ? 'براڈکاسٹ' : 'Broadcast', icon: Megaphone },
    { key: 'support', label: isUrdu ? 'سپورٹ ڈیسک' : 'Support Desk', icon: Headphones, badge: openSupportCount },
    { key: 'reports', label: isUrdu ? 'رپورٹس اور لاگز' : 'Reports & Logs', icon: FileText },
    { key: 'settings', label: isUrdu ? 'ترتیبات و QR' : 'Settings', icon: Settings },
  ];

  const selectTab = (k: AdminTab) => {
    setTab(k);
    setMobileNavOpen(false);
    setNotice(null);
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#060D0B] text-[#E6F1ED] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-[#08120F] border-r border-[#1A2F27] p-5 justify-between z-30">
        <div>
          <div className="font-display text-lg font-semibold text-[#F5C451] pb-4 border-b border-[#1A2F27]">
            Admin Console
          </div>
          <nav className="mt-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => selectTab(item.key)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    active ? 'bg-[#F5C451]/15 text-[#F5C451]' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate flex-1 text-left">{item.label}</span>
                  {Boolean(item.badge && item.badge > 0) && (
                    <span className="shrink-0 px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 animate-pulse">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-[#1A2F27] space-y-3">
          <div className="text-xs">
            <div className="text-white font-medium truncate">{admin.fullName}</div>
            <div className="font-mono-num text-[11px] text-emerald-400 truncate">{admin.adminId} · {admin.email}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2.5 rounded-xl bg-[#142620] hover:bg-red-500/20 text-xs text-slate-300 hover:text-red-200 inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/70 flex" onClick={() => setMobileNavOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-64 h-full bg-[#08120F] border-r border-[#1E362E] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-[#1E362E]">
                <span className="font-display text-lg font-semibold text-[#F5C451]">Admin Console</span>
                <button type="button" onClick={() => setMobileNavOpen(false)} className="text-slate-400">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => selectTab(item.key)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                        tab === item.key ? 'bg-[#F5C451]/15 text-[#F5C451]' : 'text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="truncate flex-1 text-left">{item.label}</span>
                      {Boolean(item.badge && item.badge > 0) && (
                        <span className="shrink-0 px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
            <button type="button" onClick={onLogout} className="w-full py-2.5 rounded-xl bg-red-500/15 text-xs text-red-200">
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 bg-[#060D0B]/92 backdrop-blur-md border-b border-[#1A2F27] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden min-w-[40px] min-h-[40px] rounded-lg bg-[#0F1D18] border border-[#1E362E] flex items-center justify-center"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base font-semibold text-white truncate">
              {navItems.find((n) => n.key === tab)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Audio Chime Mute/Unmute quick toggle button */}
            <button
              type="button"
              onClick={toggleSound}
              title={soundEnabled ? 'Alert chime is ON (Click to mute)' : 'Alert chime is MUTED (Click to unmute)'}
              className={`p-2 rounded-lg border text-xs font-medium transition-colors flex items-center gap-1.5 ${
                soundEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-red-500/15 border-red-500/35 text-red-300 hover:bg-red-500/25'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span className="hidden md:inline">{soundEnabled ? 'Chime ON' : 'Muted'}</span>
            </button>

            {/* Alert Settings Bell Button with Unread Badge */}
            <button
              type="button"
              onClick={() => selectTab('settings')}
              title="Alert & Web Push Settings"
              className="p-2 rounded-lg bg-[#0F1D18] border border-[#1E362E] text-slate-300 hover:text-[#F5C451] hover:border-[#F5C451]/40 transition-colors relative"
            >
              <Bell className="w-4 h-4" />
              {(pendingDepositsCount + pendingWithdrawalsCount + openSupportCount) > 0 && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#F5C451] animate-ping" />
              )}
            </button>

            <PWAInstallButton />
            <LangToggle />
            <span className="font-mono-num text-xs text-[#F5C451] whitespace-nowrap hidden sm:inline">{admin.adminId}</span>
          </div>
        </header>

        {/* Floating High-Priority Real-Time Alert Banner Toast */}
        {activeBannerAlert && (
          <aside
            role="status"
            aria-live="polite"
            className="fixed top-16 right-4 sm:right-8 z-50 max-w-md w-[calc(100%-2rem)] sm:w-auto"
          >
            <div className="p-4 rounded-2xl bg-[#081711] border-2 border-[#F5C451] shadow-2xl shadow-black/80 flex items-start gap-3 text-white backdrop-blur-xl">
              <div
                className={`p-2.5 rounded-xl shrink-0 ${
                  activeBannerAlert.eventType === 'deposit_request'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : activeBannerAlert.eventType === 'withdrawal_request'
                    ? 'bg-amber-500/20 text-[#F5C451] border border-[#F5C451]/40'
                    : 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
                }`}
              >
                {activeBannerAlert.eventType === 'deposit_request' && <ArrowDownLeft className="w-5 h-5" />}
                {activeBannerAlert.eventType === 'withdrawal_request' && <ArrowUpRight className="w-5 h-5" />}
                {activeBannerAlert.eventType === 'support_message' && <Headphones className="w-5 h-5" />}
              </div>
              <div className="flex-1 min-w-0 pr-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#F5C451] uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    {activeBannerAlert.title}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono-num">
                    {new Date(activeBannerAlert.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-xs text-slate-200 mt-1 font-medium leading-relaxed">
                  {activeBannerAlert.message}
                </p>
                {activeBannerAlert.data && (
                  <div className="mt-2 text-[11px] text-slate-300 font-mono-num bg-black/40 px-2 py-1 rounded border border-white/5 flex flex-wrap gap-x-2">
                    <span>User: {activeBannerAlert.data.userName ?? activeBannerAlert.data.userId}</span>
                    {activeBannerAlert.data.amount && (
                      <span>· Rs. {activeBannerAlert.data.amount.toLocaleString()}</span>
                    )}
                    {activeBannerAlert.data.method && (
                      <span>· {activeBannerAlert.data.method}</span>
                    )}
                  </div>
                )}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      selectTab(activeBannerAlert.targetSection);
                      setActiveBannerAlert(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#F5C451] text-black font-semibold text-xs hover:bg-[#ffe082] transition-colors"
                  >
                    View in {activeBannerAlert.targetSection.charAt(0).toUpperCase() + activeBannerAlert.targetSection.slice(1)} →
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveBannerAlert(null)}
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 text-slate-300 hover:text-white text-xs hover:bg-white/10"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveBannerAlert(null)}
                className="text-slate-400 hover:text-white shrink-0 -mr-1 -mt-1 p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </aside>
        )}

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 lg:px-8 py-6 space-y-5">
          {notice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-3 text-xs text-emerald-100 flex items-center justify-between gap-3">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} className="text-emerald-300">Dismiss</button>
            </div>
          )}
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} className="text-red-300">Dismiss</button>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-6">
              {/* Quick User ID Full History Lookup */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = userQuery.trim();
                  if (!q) return;
                  setTab('users');
                  searchUserProfile(q);
                }}
                className="glass-gold rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#F5C451]">
                    {isUrdu ? 'یوزر آئی ڈی مکمل ہسٹری تلاش کریں' : 'User ID Full History Lookup'}
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Enter a User ID (e.g. AB-1001) to view active/past plans, total investment, deposits received, referral commissions earned, and total referrals.
                  </p>
                </div>
                <div className="flex gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="AB-1001"
                    className="flex-1 sm:w-44 rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] text-[#08120F] text-xs font-semibold whitespace-nowrap"
                  >
                    Lookup
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ['today', 'Today'],
                  ['yesterday', 'Yesterday'],
                  ['7d', 'Last 7 Days'],
                  ['30d', 'Last 30 Days'],
                  ['custom', 'Custom'],
                  ['all', 'All Time'],
                ] as Array<[DateFilterRange, string]>).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRange(k)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                      range === k ? 'bg-[#F5C451] text-[#08120F]' : 'bg-[#0F1D18] border border-[#1E362E] text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {range === 'custom' && (
                <div className="flex flex-wrap gap-3 text-xs">
                  <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="rounded-lg bg-[#08120F] border border-[#1E362E] px-3 py-2 text-white" />
                  <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="rounded-lg bg-[#08120F] border border-[#1E362E] px-3 py-2 text-white" />
                </div>
              )}

              {overview && (
                <>
                  {/* All 14 Admin KPI Metrics */}
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                    {[
                      { label: 'Total Registered Users', value: String(overview.metrics.totalRegisteredUsers) },
                      { label: "Today's New Users", value: String(overview.metrics.todayNewUsers) },
                      { label: 'Active VIP Members', value: String(overview.metrics.totalActiveVipMembers), accent: 'gold' },
                      { label: 'Total Investments', value: formatPkr(overview.metrics.totalInvestments) },
                      { label: "Today's Investments", value: formatPkr(overview.metrics.todayInvestments) },
                      { label: 'Total Deposits', value: formatPkr(overview.metrics.totalDeposits) },
                      { label: 'Pending Deposits', value: String(overview.metrics.pendingDeposits), accent: 'emerald' },
                      { label: 'Approved Deposits', value: formatPkr(overview.metrics.approvedDeposits), accent: 'gold' },
                      { label: 'Total Withdrawals', value: formatPkr(overview.metrics.totalWithdrawals) },
                      { label: 'Pending Withdrawals', value: String(overview.metrics.pendingWithdrawals), accent: 'emerald' },
                      { label: 'Approved Withdrawals', value: formatPkr(overview.metrics.approvedWithdrawals) },
                      { label: 'Referral Commissions', value: formatPkr(overview.metrics.totalReferralCommissions) },
                      { label: 'Advertising Rewards', value: formatPkr(overview.metrics.totalAdRewards) },
                      { label: 'Support Tickets (Open / All)', value: `${overview.metrics.openSupportTickets} / ${overview.metrics.totalSupportTickets}` },
                      { label: 'Verified Ad Pool', value: formatPkr(overview.revenuePool.balance), accent: 'gold' },
                      { label: 'Pending Pool Rewards', value: formatPkr(overview.metrics.pendingPoolAdRewards) },
                    ].map((kpi) => (
                      <div key={kpi.label} className="glass-panel rounded-2xl p-4">
                        <div className="text-[11px] text-slate-400">{kpi.label}</div>
                        <div
                          className={`font-mono-num text-lg sm:text-xl font-semibold mt-1 ${
                            kpi.accent === 'gold'
                              ? 'text-[#F5C451]'
                              : kpi.accent === 'emerald'
                                ? 'text-emerald-400'
                                : 'text-white'
                          }`}
                        >
                          {kpi.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 7-Day Financial Chart */}
                  <section className="glass-panel rounded-2xl p-5">
                    <h2 className="font-display text-base font-semibold text-white mb-4">7-Day Platform Activity (PKR)</h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={overview.dailySeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1E362E" />
                          <XAxis dataKey="date" stroke="#94A3B8" fontSize={11} />
                          <YAxis stroke="#94A3B8" fontSize={11} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#0B1612', border: '1px solid #1E362E', borderRadius: 12, fontSize: 12 }}
                          />
                          <Bar dataKey="deposits" name="Approved Deposits" fill="#F5C451" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="withdrawals" name="Approved Withdrawals" fill="#10B981" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="adRewards" name="Ad Rewards" fill="#34D399" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>
                </>
              )}
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (userQuery.trim().toUpperCase().startsWith('AB-')) {
                    searchUserProfile(userQuery);
                  }
                  loadUsers(userQuery);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Enter exact User ID (e.g. AB-1001), name, or mobile number"
                    className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] pl-10 pr-4 py-3 text-sm text-white placeholder:text-slate-500"
                  />
                </div>
                <button type="submit" className="h-11 px-6 rounded-xl bg-[#10B981] text-[#04120D] font-semibold text-xs">
                  Search Member
                </button>
              </form>

              {selectedProfile && (
                <section className="glass-gold rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-mono-num text-xs text-[#F5C451]">{selectedProfile.user.userId}</div>
                      <h2 className="font-display text-xl font-semibold text-white">{selectedProfile.user.fullName}</h2>
                      <p className="text-xs text-slate-300 font-mono-num mt-0.5">
                        Mobile: {selectedProfile.user.mobileNumber} · Registered: {formatDateTime(selectedProfile.user.createdAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => toggleUserStatus(selectedProfile.user)}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                          selectedProfile.user.status === 'active'
                            ? 'bg-red-500/20 text-red-200 border border-red-500/30'
                            : 'bg-emerald-500 text-[#04120D]'
                        }`}
                      >
                        {selectedProfile.user.status === 'active' ? 'Suspend Account' : 'Reactivate Account'}
                      </button>
                      <button type="button" onClick={() => setSelectedProfile(null)} className="px-3 py-2 rounded-xl bg-[#08120F] text-xs text-slate-300">
                        Close
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-3 border-t border-white/10">
                    <div>
                      <span className="text-slate-400">Wallet Balance</span>
                      <div className="font-mono-num text-white font-semibold mt-0.5">{formatPkr(selectedProfile.user.walletBalance)}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Total Investment</span>
                      <div className="font-mono-num text-[#F5C451] font-semibold mt-0.5">{formatPkr(selectedProfile.user.totalInvestment)}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Deposits Received (Approved)</span>
                      <div className="font-mono-num text-emerald-400 font-semibold mt-0.5">
                        {formatPkr(
                          selectedProfile.deposits
                            .filter((d) => d.status === 'approved')
                            .reduce((sum, d) => sum + d.amount, 0)
                        )}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">Referral Commission Earned</span>
                      <div className="font-mono-num text-[#F5C451] font-semibold mt-0.5">
                        {formatPkr(selectedProfile.user.totalReferralCommission)}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">Total Referrals</span>
                      <div className="font-mono-num text-white font-semibold mt-0.5">{selectedProfile.referredUsers.length}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Ad Rewards Earned</span>
                      <div className="font-mono-num text-emerald-400 font-semibold mt-0.5">{formatPkr(selectedProfile.user.totalAdRewards)}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Referred By</span>
                      <div className="font-mono-num text-slate-200 mt-0.5">
                        {selectedProfile.referrer ? `${selectedProfile.referrer.userId} (${selectedProfile.referrer.fullName})` : 'None'}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">Support Tickets</span>
                      <div className="font-mono-num text-slate-200 mt-0.5">{selectedProfile.supportTickets.length}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Approved Withdrawals & Gate</span>
                      <div className="font-mono-num text-slate-200 mt-0.5">
                        {selectedProfile.withdrawalGate?.completedWithdrawals ?? 0} approved ·{' '}
                        {!selectedProfile.withdrawalGate?.referralRequired ? (
                          <span className="text-emerald-400">Free (&lt;5)</span>
                        ) : selectedProfile.withdrawalGate.referralUnlocked ? (
                          <span className="text-[#F5C451]">1 Unlocked</span>
                        ) : (
                          <span className="text-amber-300">Needs VIP 1 Ref</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Active & Past Plans Full List */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-white/10 text-xs">
                    <div>
                      <div className="font-medium text-white mb-1.5">
                        Active & Past VIP Plans ({selectedProfile.investments.length})
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1.5">
                        {selectedProfile.investments.length === 0 ? (
                          <div className="text-slate-400">No plans purchased yet.</div>
                        ) : (
                          selectedProfile.investments.map((inv) => (
                            <div key={inv.id} className="font-mono-num text-slate-200 flex justify-between gap-2">
                              <span className="truncate">{inv.planName} ({formatPkr(inv.amount)})</span>
                              <span className={inv.status === 'active' ? 'text-[#F5C451] shrink-0' : 'text-slate-400 shrink-0'}>
                                {inv.status}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="font-medium text-white mb-1.5">
                        Referred Members ({selectedProfile.referredUsers.length})
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1.5">
                        {selectedProfile.referredUsers.length === 0 ? (
                          <div className="text-slate-400">No referrals yet.</div>
                        ) : (
                          selectedProfile.referredUsers.map((ru) => (
                            <div key={ru.userId} className="font-mono-num text-slate-300">
                              {ru.userId} · {ru.fullName} ({ru.mobileNumber})
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-white/10 text-xs">
                    <div>
                      <div className="font-medium text-white mb-1.5">Deposits ({selectedProfile.deposits.length})</div>
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {selectedProfile.deposits.map((d) => (
                          <div key={d.id} className="font-mono-num text-slate-300">{d.planName} · {formatPkr(d.amount)} · {d.status}</div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="font-medium text-white mb-1.5">Withdrawals ({selectedProfile.withdrawals.length})</div>
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {selectedProfile.withdrawals.map((w) => (
                          <div key={w.id} className="font-mono-num text-slate-300">{formatPkr(w.amount)} · {w.paymentMethod} · {w.status}</div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="font-medium text-white mb-1.5">Ad Activity ({selectedProfile.dailyAdActivity.length})</div>
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {selectedProfile.dailyAdActivity.slice(0, 12).map((a) => (
                          <div key={a.id} className="text-slate-300">{a.adTitle} · <span className="font-mono-num text-emerald-400">{formatPkr(a.rewardAmount)}</span></div>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>
              )}

              <section className="glass-panel rounded-2xl p-5 overflow-x-auto">
                <h3 className="font-display text-base font-semibold text-white mb-3">Registered Members ({usersList.length})</h3>
                {usersList.length === 0 ? (
                  <p className="text-xs text-slate-400">No members found.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-[#1E362E]">
                      <tr>
                        <th className="py-2 pr-4">User ID</th>
                        <th className="py-2 pr-4">Name / Mobile</th>
                        <th className="py-2 pr-4 text-right">Wallet</th>
                        <th className="py-2 pr-4 text-right">Invested</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E362E]/70">
                      {usersList.map((u) => (
                        <tr key={u.id}>
                          <td className="py-3 pr-4 font-mono-num text-emerald-400 whitespace-nowrap">{u.userId}</td>
                          <td className="py-3 pr-4">
                            <div className="text-white font-medium">{u.fullName}</div>
                            <div className="font-mono-num text-[11px] text-slate-400">{u.mobileNumber}</div>
                          </td>
                          <td className="py-3 pr-4 font-mono-num text-right text-white">{formatPkr(u.walletBalance)}</td>
                          <td className="py-3 pr-4 font-mono-num text-right text-[#F5C451]">{formatPkr(u.totalInvestment)}</td>
                          <td className="py-3 pr-4 capitalize">{u.status}</td>
                          <td className="py-3 text-right">
                            <button
                              type="button"
                              onClick={() => searchUserProfile(u.userId)}
                              className="px-3 py-1.5 rounded-lg bg-[#142620] hover:bg-[#1E362E] text-emerald-400 font-medium whitespace-nowrap"
                            >
                              Full Profile
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          )}

          {tab === 'deposits' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setDepositFilter(s)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium capitalize ${
                      depositFilter === s ? 'bg-[#10B981] text-[#04120D]' : 'bg-[#0F1D18] border border-[#1E362E] text-slate-300'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <section className="glass-panel rounded-2xl p-5 overflow-x-auto">
                {deposits.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">No {depositFilter} deposit requests.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-[#1E362E]">
                      <tr>
                        <th className="py-2 pr-4">Member / Plan</th>
                        <th className="py-2 pr-4">Method / TID</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Status / Elapsed</th>
                        <th className="py-2 pr-4">Proof</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E362E]/70">
                      {deposits.map((d) => {
                        const sUrl = screenshotUrl(d.screenshotFile, token);
                        return (
                          <tr key={d.id}>
                            <td className="py-3 pr-4">
                              <div className="text-white font-medium">{d.userName} · <span className="font-mono-num text-emerald-400">{d.userId}</span></div>
                              <div className="text-[11px] text-slate-400">{d.planName}</div>
                            </td>
                            <td className="py-3 pr-4 font-mono-num text-slate-300 whitespace-nowrap">
                              {d.paymentMethod} · {d.transactionId}
                            </td>
                            <td className="py-3 pr-4 font-mono-num text-right text-[#F5C451] whitespace-nowrap">{formatPkr(d.amount)}</td>
                            <td className="py-3 pr-4 whitespace-nowrap">
                              {d.status === 'pending' ? (
                                <div className="text-emerald-400 font-semibold inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" /> Pending · {formatElapsed(d.createdAt, nowMs)}
                                </div>
                              ) : d.status === 'approved' ? (
                                <span className="text-[#F5C451] font-semibold">SUCCESS</span>
                              ) : (
                                <span className="text-red-400 font-semibold">Rejected</span>
                              )}
                            </td>
                            <td className="py-3 pr-4">
                              {sUrl ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewUrl(sUrl)}
                                  className="inline-flex items-center gap-1 text-emerald-400"
                                >
                                  <ImageIcon className="w-3.5 h-3.5" /> View
                                </button>
                              ) : '—'}
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              {d.status === 'pending' ? (
                                <div className="inline-flex gap-2">
                                  <button type="button" onClick={() => approveDeposit(d.id)} className="px-3 py-1.5 rounded-lg bg-[#10B981] text-[#04120D] font-semibold">
                                    Approve
                                  </button>
                                  <button type="button" onClick={() => rejectDeposit(d.id)} className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-200 font-medium">
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                <span className="font-mono-num text-slate-500">{formatDateTime(d.reviewedAt)}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          )}

          {tab === 'withdrawals' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setWithdrawalFilter(s)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium capitalize ${
                      withdrawalFilter === s ? 'bg-[#10B981] text-[#04120D]' : 'bg-[#0F1D18] border border-[#1E362E] text-slate-300'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <section className="glass-panel rounded-2xl p-5 overflow-x-auto">
                {withdrawals.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">No {withdrawalFilter} withdrawal requests.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-[#1E362E]">
                      <tr>
                        <th className="py-2 pr-4">Member</th>
                        <th className="py-2 pr-4">Payout Account</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Status / Elapsed</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E362E]/70">
                      {withdrawals.map((w) => (
                        <tr key={w.id}>
                          <td className="py-3 pr-4">
                            <div className="text-white font-medium">{w.userName}</div>
                            <div className="font-mono-num text-[11px] text-emerald-400">{w.userId}</div>
                          </td>
                          <td className="py-3 pr-4 text-slate-200 whitespace-nowrap">
                            {w.paymentMethod} · {w.accountHolderName} · <span className="font-mono-num">{w.mobileAccountNumber}</span>
                          </td>
                          <td className="py-3 pr-4 font-mono-num text-right text-[#F5C451] whitespace-nowrap">{formatPkr(w.amount)}</td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            {w.status === 'pending' ? (
                              <span className="text-emerald-400 font-medium inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" /> Pending · {formatElapsed(w.createdAt, nowMs)}
                              </span>
                            ) : (
                              <span className={w.status === 'approved' ? 'text-[#F5C451] font-semibold' : 'text-red-400'}>
                                {w.status}
                              </span>
                            )}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            {w.status === 'pending' ? (
                              <div className="inline-flex gap-2">
                                <button type="button" onClick={() => approveWithdrawal(w.id)} className="px-3 py-1.5 rounded-lg bg-[#F5C451] text-[#08120F] font-semibold">
                                  Approve Paid
                                </button>
                                <button type="button" onClick={() => rejectWithdrawal(w.id)} className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-200 font-medium">
                                  Reject & Refund
                                </button>
                              </div>
                            ) : (
                              <span className="font-mono-num text-slate-500">{w.payoutReference ?? formatDateTime(w.reviewedAt)}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          )}

          {tab === 'plans' && <AdminPlansTab token={token} onNotice={flashNotice} onError={flashError} />}
          {tab === 'ads' && <AdminAdsRevenueTab token={token} onNotice={flashNotice} onError={flashError} />}
          {tab === 'broadcast' && <AdminBroadcastTab token={token} onNotice={flashNotice} onError={flashError} />}
          {tab === 'support' && (
            <AdminSupportTab token={token} onNotice={flashNotice} onError={flashError} onConfigUpdated={onConfigUpdated} />
          )}
          {tab === 'reports' && <AdminReportsTab token={token} onError={flashError} />}
          {tab === 'settings' && (
            <AdminSettingsTab token={token} onNotice={flashNotice} onError={flashError} onConfigUpdated={onConfigUpdated} />
          )}
        </main>
      </div>

      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative max-w-lg w-full bg-[#0B1612] border border-[#1E362E] rounded-2xl p-4">
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              className="absolute right-3 top-3 w-8 h-8 rounded-lg bg-black/70 text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={previewUrl} alt="Payment receipt screenshot" className="w-full max-h-[75vh] object-contain rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
}
