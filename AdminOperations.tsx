import React, { useEffect, useState } from 'react';
import {
  Download,
  Megaphone,
  Plus,
  QrCode,
  Send,
  Trash2,
  CheckCircle2,
  Clock,
  Bell,
  Volume2,
  VolumeX,
  Radio,
  Check,
  Smartphone,
  ShieldCheck,
} from 'lucide-react';
import type {
  AdCampaign,
  AdminAlertLogEntry,
  AdminAlertSettings,
  AdminAuditLog,
  BroadcastRecord,
  DateFilterRange,
  PlatformSettings,
  ReferralCommissionRecord,
  RevenuePoolEntry,
  SupportMessage,
  SupportTicket,
  VipPlan,
  WalletTransaction,
} from '../shared/types.ts';
import { apiRequest, formatDateTime, formatElapsed, formatPkr, readImageAsDataUrl, screenshotUrl } from '../lib/api.ts';
import { playAlertChime, setupAdminWebPush } from '../lib/adminAlerts.ts';
import { useLang } from '../lib/i18n.tsx';

interface AdminPlansTabProps {
  token: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminPlansTab({ token, onNotice, onError }: AdminPlansTabProps) {
  const [plans, setPlans] = useState<VipPlan[]>([]);
  const [editing, setEditing] = useState<Record<string, VipPlan>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = async () => {
    const res = await apiRequest<{ plans: VipPlan[] }>('/api/admin/plans', { token });
    setPlans(res.plans);
    const map: Record<string, VipPlan> = {};
    for (const p of res.plans) map[p.id] = { ...p };
    setEditing(map);
  };

  useEffect(() => {
    load().catch((e) => onError(e.message));
  }, [token]);

  const updateField = <K extends keyof VipPlan>(id: string, key: K, val: VipPlan[K]) => {
    setEditing((prev) => {
      const nextDraft = { ...prev[id], [key]: val };
      if (key === 'dailyAds' || key === 'rewardPerAd' || key === 'durationDays') {
        delete nextDraft.totalReturn;
      }
      return { ...prev, [id]: nextDraft };
    });
  };

  const savePlan = async (id: string) => {
    const p = editing[id];
    if (!p) return;
    setSavingId(id);
    try {
      await apiRequest(`/api/admin/plans/${id}`, {
        method: 'PUT',
        token,
        body: {
          name: p.name,
          amount: Number(p.amount),
          dailyAds: Number(p.dailyAds),
          rewardPerAd: Number(p.rewardPerAd),
          durationDays: Number(p.durationDays),
          active: p.active,
          description: p.description,
        },
      });
      onNotice(`Saved ${p.name} successfully.`);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Unable to save plan.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Edit All 20 VIP Plans</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          All 20 VIP plans strictly range from PKR 300 to PKR 150,000 over 30-day durations. Plan amounts, daily ad counts, reward per ad, duration, and active status are editable and logged.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plans.map((plan) => {
          const draft = editing[plan.id] ?? plan;
          const totalProj =
            draft.totalReturn ??
            Math.round((Number(draft.dailyAds) * Number(draft.rewardPerAd) * Number(draft.durationDays) + Number.EPSILON) * 100) / 100;
          const dailyReward =
            Math.round((totalProj / Math.max(1, Number(draft.durationDays)) + Number.EPSILON) * 100) / 100;
          return (
            <div key={plan.id} className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => updateField(plan.id, 'name', e.target.value)}
                  className="flex-1 min-w-0 bg-[#08120F] border border-[#1E362E] rounded-lg px-3 py-1.5 text-sm font-semibold text-[#F5C451] focus:outline-none focus:border-[#10B981]"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.active}
                    onChange={(e) => updateField(plan.id, 'active', e.target.checked)}
                    className="accent-[#10B981]"
                  />
                  Active
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="block">
                  <span className="text-slate-400">Amount (PKR)</span>
                  <input
                    type="number"
                    value={draft.amount}
                    onChange={(e) => updateField(plan.id, 'amount', Number(e.target.value))}
                    className="mt-1 w-full bg-[#08120F] border border-[#1E362E] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-400">Duration (Days)</span>
                  <input
                    type="number"
                    value={draft.durationDays}
                    onChange={(e) => updateField(plan.id, 'durationDays', Number(e.target.value))}
                    className="mt-1 w-full bg-[#08120F] border border-[#1E362E] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-400">Daily Ads</span>
                  <input
                    type="number"
                    value={draft.dailyAds}
                    onChange={(e) => updateField(plan.id, 'dailyAds', Number(e.target.value))}
                    className="mt-1 w-full bg-[#08120F] border border-[#1E362E] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-400">Reward / Ad (PKR)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={draft.rewardPerAd}
                    onChange={(e) => updateField(plan.id, 'rewardPerAd', Number(e.target.value))}
                    className="mt-1 w-full bg-[#08120F] border border-[#1E362E] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#1E362E] text-[11px] font-mono-num">
                <span className="text-slate-400">
                  Daily: <span className="text-emerald-400">{formatPkr(dailyReward)}</span> · Total:{' '}
                  <span className="text-[#F5C451]">{formatPkr(totalProj)}</span> · Ref:{' '}
                  <span className={Number(draft.amount) < 1000 ? 'text-emerald-300' : 'text-[#F5C451]'}>
                    {Number(draft.amount) < 1000 ? '5% one-time' : '3% + 2% daily'}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={savingId === plan.id}
                  onClick={() => savePlan(plan.id)}
                  className="px-4 py-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#04120D] font-semibold font-sans"
                >
                  {savingId === plan.id ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AdminAdsRevenueTab({ token, onNotice, onError }: AdminPlansTabProps) {
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [revenue, setRevenue] = useState<{
    balance: number;
    totalDeposited: number;
    totalDisbursed: number;
    pendingAdPayouts: number;
    enforceRevenuePoolCap: boolean;
    entries: RevenuePoolEntry[];
  } | null>(null);

  const [sponsorName, setSponsorName] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [revAmount, setRevAmount] = useState('');
  const [revNote, setRevNote] = useState('');

  const [newAdTitle, setNewAdTitle] = useState('');
  const [newAdSponsor, setNewAdSponsor] = useState('');
  const [newAdDuration, setNewAdDuration] = useState('10');
  const [newAdMinTier, setNewAdMinTier] = useState('1');
  const [newAdMaxTier, setNewAdMaxTier] = useState('20');
  const [newAdRewardOverride, setNewAdRewardOverride] = useState('');

  const load = async () => {
    const [adsRes, revRes] = await Promise.all([
      apiRequest<{ campaigns: AdCampaign[] }>('/api/admin/ads', { token }),
      apiRequest<NonNullable<typeof revenue>>('/api/admin/revenue', { token }),
    ]);
    setCampaigns(adsRes.campaigns);
    setRevenue(revRes);
  };

  useEffect(() => {
    load().catch((e) => onError(e.message));
  }, [token]);

  const submitRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ settledCount: number; settledAmount: number }>('/api/admin/revenue', {
        method: 'POST',
        token,
        body: { sponsorName, referenceId, amount: Number(revAmount), note: revNote },
      });
      setSponsorName('');
      setReferenceId('');
      setRevAmount('');
      setRevNote('');
      onNotice(
        `Verified ad revenue logged.${res.settledCount > 0 ? ` Settled ${res.settledCount} queued rewards (${formatPkr(res.settledAmount)}).` : ''}`
      );
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to log revenue.');
    }
  };

  const createAd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/ads', {
        method: 'POST',
        token,
        body: {
          title: newAdTitle,
          sponsorName: newAdSponsor,
          durationSeconds: Number(newAdDuration),
          minPlanTier: Number(newAdMinTier),
          maxPlanTier: Number(newAdMaxTier),
          rewardOverride: newAdRewardOverride ? Number(newAdRewardOverride) : null,
        },
      });
      setNewAdTitle('');
      setNewAdSponsor('');
      setNewAdRewardOverride('');
      onNotice('New advertising campaign created.');
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create campaign.');
    }
  };

  const toggleAd = async (ad: AdCampaign) => {
    try {
      await apiRequest(`/api/admin/ads/${ad.id}`, {
        method: 'PUT',
        token,
        body: { active: !ad.active },
      });
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update campaign.');
    }
  };

  const deleteAd = async (id: string) => {
    try {
      await apiRequest(`/api/admin/ads/${id}`, { method: 'DELETE', token });
      onNotice('Campaign removed.');
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to remove campaign.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Revenue Pool Summary + Deposit Verified Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-gold rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-lg font-semibold text-white">Verified Ad Revenue Pool</h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-slate-400">Available Pool</div>
              <div className="font-mono-num text-xl font-semibold text-[#F5C451] mt-0.5">
                {formatPkr(revenue?.balance ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Pending Ad Payouts</div>
              <div className="font-mono-num text-xl font-semibold text-amber-300 mt-0.5">
                {formatPkr(revenue?.pendingAdPayouts ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Total Verified Inflow</div>
              <div className="font-mono-num text-sm text-emerald-400 mt-0.5">
                {formatPkr(revenue?.totalDeposited ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Total Disbursed</div>
              <div className="font-mono-num text-sm text-white mt-0.5">
                {formatPkr(revenue?.totalDisbursed ?? 0)}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 max-h-40 overflow-y-auto divide-y divide-[#1E362E]">
            {(revenue?.entries ?? []).length === 0 ? (
              <p className="text-xs text-slate-400">No sponsor revenue inflows recorded yet.</p>
            ) : (
              revenue?.entries.map((entry) => (
                <div key={entry.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-slate-100 truncate">{entry.sponsorName}</div>
                    <div className="font-mono-num text-[10px] text-slate-400">{entry.referenceId} · {formatDateTime(entry.createdAt)}</div>
                  </div>
                  <div className="font-mono-num text-emerald-400 whitespace-nowrap">+{formatPkr(entry.amount)}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <form onSubmit={submitRevenue} className="glass-panel rounded-2xl p-5 space-y-3">
          <h3 className="font-display text-lg font-semibold text-white">Log Verified Sponsor Revenue</h3>
          <p className="text-xs text-slate-400">Record verified advertiser payments to fund daily ad reward payouts and settle queued views automatically.</p>
          <input
            type="text"
            required
            placeholder="Sponsor / Advertiser Name"
            value={sponsorName}
            onChange={(e) => setSponsorName(e.target.value)}
            className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Invoice / Reference ID"
              value={referenceId}
              onChange={(e) => setReferenceId(e.target.value)}
              className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
            <input
              type="number"
              required
              min="1"
              placeholder="Amount (PKR)"
              value={revAmount}
              onChange={(e) => setRevAmount(e.target.value)}
              className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
          </div>
          <input
            type="text"
            placeholder="Optional note"
            value={revNote}
            onChange={(e) => setRevNote(e.target.value)}
            className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
          />
          <button
            type="submit"
            className="w-full h-11 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] text-[#08120F] font-semibold text-xs"
          >
            Record Verified Revenue Inflow
          </button>
        </form>
      </div>

      {/* Add New Ad Campaign */}
      <form onSubmit={createAd} className="glass-panel rounded-2xl p-5 space-y-3">
        <h3 className="font-display text-base font-semibold text-white flex items-center gap-2">
          <Plus className="w-4 h-4 text-emerald-400" /> Add Advertising Campaign
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <input
            type="text"
            required
            placeholder="Campaign Title"
            value={newAdTitle}
            onChange={(e) => setNewAdTitle(e.target.value)}
            className="rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-white"
          />
          <input
            type="text"
            required
            placeholder="Sponsor Name"
            value={newAdSponsor}
            onChange={(e) => setNewAdSponsor(e.target.value)}
            className="rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-white"
          />
          <input
            type="number"
            min="5"
            max="120"
            placeholder="Duration (sec)"
            value={newAdDuration}
            onChange={(e) => setNewAdDuration(e.target.value)}
            className="rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 font-mono-num text-white"
          />
          <input
            type="number"
            min="1"
            max="20"
            placeholder="Min VIP Tier"
            value={newAdMinTier}
            onChange={(e) => setNewAdMinTier(e.target.value)}
            className="rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 font-mono-num text-white"
          />
          <input
            type="number"
            min="1"
            max="20"
            placeholder="Max VIP Tier"
            value={newAdMaxTier}
            onChange={(e) => setNewAdMaxTier(e.target.value)}
            className="rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 font-mono-num text-white"
          />
          <input
            type="number"
            min="0"
            step="0.5"
            placeholder="Reward override (blank = plan rate)"
            value={newAdRewardOverride}
            onChange={(e) => setNewAdRewardOverride(e.target.value)}
            className="rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 font-mono-num text-white"
          />
        </div>
        <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120D] font-semibold text-xs">
          Create Campaign
        </button>
      </form>

      {/* Campaigns List */}
      <div className="glass-panel rounded-2xl p-5 overflow-x-auto">
        <h3 className="font-display text-base font-semibold text-white mb-3">Active & Inactive Campaigns ({campaigns.length})</h3>
        <table className="w-full text-left text-xs">
          <thead className="text-slate-400 border-b border-[#1E362E]">
            <tr>
              <th className="py-2 pr-4">Title / Sponsor</th>
              <th className="py-2 pr-4">Tiers</th>
              <th className="py-2 pr-4">Duration</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E362E]/70">
            {campaigns.map((ad) => (
              <tr key={ad.id}>
                <td className="py-3 pr-4">
                  <div className="text-white font-medium">{ad.title}</div>
                  <div className="text-[11px] text-slate-400">{ad.sponsorName} · {ad.category}</div>
                </td>
                <td className="py-3 pr-4 font-mono-num text-slate-300">VIP {ad.minPlanTier}–{ad.maxPlanTier}</td>
                <td className="py-3 pr-4 font-mono-num text-slate-300">{ad.durationSeconds}s</td>
                <td className="py-3 pr-4">
                  <button
                    type="button"
                    onClick={() => toggleAd(ad)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-medium ${
                      ad.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700/50 text-slate-300'
                    }`}
                  >
                    {ad.active ? 'Active' : 'Inactive'}
                  </button>
                </td>
                <td className="py-3 text-right">
                  <button
                    type="button"
                    onClick={() => deleteAd(ad.id)}
                    aria-label="Delete campaign"
                    className="p-2 rounded-lg text-red-400 hover:bg-red-500/15"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminSupportTab({
  token,
  onNotice,
  onError,
  onConfigUpdated,
}: AdminPlansTabProps & { onConfigUpdated: () => void }) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [messagesByTicket, setMessagesByTicket] = useState<Record<string, SupportMessage[]>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [supportOnline, setSupportOnline] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());

  const load = async () => {
    const res = await apiRequest<{
      tickets: SupportTicket[];
      messagesByTicket: Record<string, SupportMessage[]>;
      supportOnline: boolean;
    }>('/api/admin/support/tickets', { token });
    setTickets(res.tickets);
    setMessagesByTicket(res.messagesByTicket);
    setSupportOnline(res.supportOnline);
  };

  useEffect(() => {
    load().catch((e) => onError(e.message));
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [token]);

  const toggleOnline = async () => {
    try {
      const next = !supportOnline;
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        token,
        body: { supportOnline: next },
      });
      setSupportOnline(next);
      onNotice(`Support desk is now ${next ? 'ONLINE' : 'OFFLINE'} for users.`);
      onConfigUpdated();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Unable to update support status.');
    }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    try {
      await apiRequest(`/api/admin/support/tickets/${selectedId}/reply`, {
        method: 'POST',
        token,
        body: { message: replyText.trim() },
      });
      setReplyText('');
      onNotice('Support reply sent.');
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Unable to send reply.');
    }
  };

  const setTicketStatus = async (id: string, status: 'open' | 'in_progress' | 'resolved') => {
    try {
      await apiRequest(`/api/admin/support/tickets/${id}/status`, {
        method: 'PATCH',
        token,
        body: { status },
      });
      onNotice(`Ticket ${id} marked ${status}.`);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Unable to update ticket.');
    }
  };

  const activeTicket = tickets.find((t) => t.id === selectedId) ?? tickets[0] ?? null;
  const activeMessages = activeTicket ? messagesByTicket[activeTicket.id] ?? [] : [];

  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Customer Support Desk</h2>
          <p className="text-xs text-slate-400">
            This toggle controls the real Online / Offline status displayed inside the floating red support chat widget.
          </p>
        </div>
        <button
          type="button"
          onClick={toggleOnline}
          className={`px-5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
            supportOnline
              ? 'bg-emerald-500 text-[#04120D]'
              : 'bg-[#142620] border border-amber-500/40 text-amber-300'
          }`}
        >
          {supportOnline ? 'Status: ONLINE (Click to go Offline)' : 'Status: OFFLINE (Click to go Online)'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="glass-panel rounded-2xl p-4 max-h-[540px] overflow-y-auto divide-y divide-[#1E362E]">
          {tickets.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No support tickets submitted yet.</p>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full py-3 px-2 text-left rounded-lg transition-colors ${
                  activeTicket?.id === t.id ? 'bg-[#142620]' : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white truncate">{t.subject}</span>
                  <span className="font-mono-num text-[10px] text-[#F5C451]">{t.id}</span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 font-mono-num">
                  {t.userId} · {t.userName}
                </div>
                <div className="text-[11px] mt-1">
                  {t.status === 'resolved' ? (
                    <span className="text-emerald-400 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Resolved
                    </span>
                  ) : (
                    <span className="text-amber-300 inline-flex items-center gap-1 font-mono-num">
                      <Clock className="w-3 h-3" /> {t.status} · {formatElapsed(t.createdAt, nowMs)}
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="glass-panel rounded-2xl p-4 lg:col-span-2 flex flex-col min-h-[420px]">
          {activeTicket ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1E362E]">
                <div>
                  <div className="font-display text-base font-semibold text-white">{activeTicket.subject}</div>
                  <div className="text-xs font-mono-num text-slate-400">
                    {activeTicket.id} · {activeTicket.userId} ({activeTicket.userName})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {activeTicket.status !== 'resolved' ? (
                    <button
                      type="button"
                      onClick={() => setTicketStatus(activeTicket.id, 'resolved')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-medium"
                    >
                      Mark Resolved
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTicketStatus(activeTicket.id, 'open')}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-medium"
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-3 max-h-[340px]">
                {activeMessages.map((m) => {
                  const img = screenshotUrl(m.screenshotFile, token);
                  const isAdmin = m.senderRole === 'admin';
                  return (
                    <div key={m.id} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs ${
                          isAdmin
                            ? 'bg-emerald-600/25 border border-emerald-500/35 text-emerald-50'
                            : 'bg-[#08120F] border border-[#1E362E] text-slate-100'
                        }`}
                      >
                        <div className="text-[10px] text-slate-400 mb-1">
                          {m.senderName} · {formatDateTime(m.createdAt)}
                        </div>
                        <p className="whitespace-pre-wrap break-words">{m.message}</p>
                        {img && (
                          <a href={img} target="_blank" rel="noreferrer" className="block mt-2">
                            <img src={img} alt="Attachment" className="max-h-40 rounded-lg border border-white/10" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={sendReply} className="pt-3 border-t border-[#1E362E] flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write administrator reply..."
                  className="flex-1 rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-xs text-white"
                />
                <button
                  type="submit"
                  className="px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120D] font-semibold text-xs inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Reply
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
              Select a support ticket to view conversation history and reply.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AdminReportsTab({ token, onError }: { token: string; onError: (msg: string) => void }) {
  const [range, setRange] = useState<DateFilterRange>('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<{
    summary: {
      approvedDepositsSum: number;
      approvedWithdrawalsSum: number;
      netCashflow: number;
      adRewardsSum: number;
      referralsSum: number;
      transactionCount: number;
      auditLogCount: number;
    };
    transactions: WalletTransaction[];
    auditLogs: AdminAuditLog[];
    referrals: ReferralCommissionRecord[];
  } | null>(null);

  const load = async () => {
    const qs = new URLSearchParams({ range });
    if (range === 'custom' && from) qs.set('from', from);
    if (range === 'custom' && to) qs.set('to', to);
    const res = await apiRequest<NonNullable<typeof report>>(`/api/admin/reports?${qs.toString()}`, { token });
    setReport(res);
  };

  useEffect(() => {
    load().catch((e) => onError(e.message));
  }, [token, range, from, to]);

  const exportCsv = () => {
    if (!report) return;
    const rows = [
      ['Timestamp', 'Admin ID', 'Action', 'Target', 'User ID', 'Amount', 'Status', 'Details'],
      ...report.auditLogs.map((l) => [
        l.createdAt,
        l.adminId,
        l.action,
        `${l.targetType}:${l.targetId}`,
        l.userId ?? '',
        l.amount ?? '',
        l.status,
        `"${l.details.replace(/"/g, '""')}"`,
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `albarakah-audit-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {([
            ['today', 'Today'],
            ['yesterday', 'Yesterday'],
            ['7d', 'Last 7 Days'],
            ['30d', 'Last 30 Days'],
            ['custom', 'Custom Date'],
            ['all', 'All Time'],
          ] as Array<[DateFilterRange, string]>).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setRange(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                range === k ? 'bg-[#10B981] text-[#04120D]' : 'bg-[#0F1D18] border border-[#1E362E] text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142620] border border-[#1E362E] text-xs font-medium text-[#F5C451]"
        >
          <Download className="w-3.5 h-3.5" /> Export Audit CSV
        </button>
      </div>

      {range === 'custom' && (
        <div className="flex flex-wrap gap-3 text-xs">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg bg-[#08120F] border border-[#1E362E] px-3 py-2 text-white" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg bg-[#08120F] border border-[#1E362E] px-3 py-2 text-white" />
        </div>
      )}

      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-[11px] text-slate-400">Approved Deposits</div>
            <div className="font-mono-num text-lg font-semibold text-[#F5C451] mt-0.5">{formatPkr(report.summary.approvedDepositsSum)}</div>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-[11px] text-slate-400">Approved Withdrawals</div>
            <div className="font-mono-num text-lg font-semibold text-white mt-0.5">{formatPkr(report.summary.approvedWithdrawalsSum)}</div>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-[11px] text-slate-400">Net Cashflow</div>
            <div className="font-mono-num text-lg font-semibold text-emerald-400 mt-0.5">{formatPkr(report.summary.netCashflow)}</div>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-[11px] text-slate-400">Ad Rewards Paid</div>
            <div className="font-mono-num text-lg font-semibold text-white mt-0.5">{formatPkr(report.summary.adRewardsSum)}</div>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-[11px] text-slate-400">Referral Bonus</div>
            <div className="font-mono-num text-lg font-semibold text-emerald-300 mt-0.5">{formatPkr(report.summary.referralsSum)}</div>
          </div>
        </div>
      )}

      <div className="glass-panel rounded-2xl p-5 overflow-x-auto">
        <h3 className="font-display text-base font-semibold text-white mb-3">Admin Audit Logs</h3>
        {(report?.auditLogs ?? []).length === 0 ? (
          <p className="text-xs text-slate-400">No audit logs in selected period.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="text-slate-400 border-b border-[#1E362E]">
              <tr>
                <th className="py-2 pr-4">Timestamp</th>
                <th className="py-2 pr-4">Admin</th>
                <th className="py-2 pr-4">Action</th>
                <th className="py-2 pr-4">User / Amount</th>
                <th className="py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E362E]/70">
              {report?.auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 pr-4 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                  <td className="py-2.5 pr-4 font-mono-num text-emerald-400 whitespace-nowrap">{log.adminId}</td>
                  <td className="py-2.5 pr-4 text-[#F5C451] whitespace-nowrap">{log.action}</td>
                  <td className="py-2.5 pr-4 font-mono-num text-slate-200 whitespace-nowrap">
                    {log.userId ?? '—'}{log.amount !== null ? ` · ${formatPkr(log.amount)}` : ''}
                  </td>
                  <td className="py-2.5 text-slate-300 min-w-[220px]">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function AdminBroadcastTab({ token, onNotice, onError }: AdminPlansTabProps) {
  const { isUrdu } = useLang();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState<'info' | 'success' | 'warning' | 'error'>('info');
  const [broadcasts, setBroadcasts] = useState<BroadcastRecord[]>([]);
  const [sending, setSending] = useState(false);

  const load = async () => {
    const res = await apiRequest<{ broadcasts: BroadcastRecord[] }>('/api/admin/broadcasts', { token });
    setBroadcasts(res.broadcasts);
  };

  useEffect(() => {
    load().catch((e) => onError(e.message));
  }, [token]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const res = await apiRequest<{ broadcast: BroadcastRecord }>('/api/admin/broadcast', {
        method: 'POST',
        token,
        body: { title, message, kind },
      });
      setTitle('');
      setMessage('');
      onNotice(`Broadcast delivered immediately to ${res.broadcast.recipientCount} registered users.`);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to send broadcast.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleSend} className="glass-gold rounded-2xl p-6 space-y-4 max-w-3xl">
        <div className="flex items-start gap-3">
          <Megaphone className="w-5 h-5 text-[#F5C451] shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-xl font-semibold text-white">
              {isUrdu ? 'تمام صارفین کو براڈکاسٹ پیغام بھیجیں' : 'Broadcast Notification to All Users'}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {isUrdu
                ? 'کوئی بھی اپڈیٹ، پروموشن یا اعلان لکھ کر بھیجیں؛ یہ فوراً تمام صارفین کے بیل آئیکن میں پہنچ جائے گا۔'
                : 'Type an update, announcement, or promotion and click Send to deliver it immediately to every registered user’s Notification Bell.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="block sm:col-span-2">
            <span className="text-slate-300">{isUrdu ? 'عنوان' : 'Notification Title'}</span>
            <input
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. New Campaign Update / Promo Notice"
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
            />
          </label>
          <label className="block">
            <span className="text-slate-300">{isUrdu ? 'قسم' : 'Type'}</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
            >
              <option value="info">Announcement</option>
              <option value="success">Promotion / Good News</option>
              <option value="warning">Important Warning</option>
            </select>
          </label>
        </div>

        <label className="block text-xs">
          <span className="text-slate-300">{isUrdu ? 'پیغام' : 'Message'}</span>
          <textarea
            required
            rows={4}
            maxLength={600}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write the message to deliver to all registered members (English or Urdu supported)..."
            className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white resize-y"
          />
        </label>

        <button
          type="submit"
          disabled={sending}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] disabled:opacity-50 text-[#08120F] font-semibold text-xs"
        >
          <Send className="w-4 h-4" />
          {sending ? 'Sending...' : isUrdu ? 'تمام صارفین کو بھیجیں' : 'Send Broadcast Now'}
        </button>
      </form>

      <section className="glass-panel rounded-2xl p-5 overflow-x-auto">
        <h3 className="font-display text-base font-semibold text-white mb-3">
          Broadcast History ({broadcasts.length})
        </h3>
        {broadcasts.length === 0 ? (
          <p className="text-xs text-slate-400">No broadcasts sent yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="text-slate-400 border-b border-[#1E362E]">
              <tr>
                <th className="py-2 pr-4">Title & Message</th>
                <th className="py-2 pr-4">Recipients</th>
                <th className="py-2 pr-4">Sent By</th>
                <th className="py-2">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E362E]/70">
              {broadcasts.map((b) => (
                <tr key={b.id}>
                  <td className="py-3 pr-4">
                    <div className="text-white font-medium">{b.title}</div>
                    <div className="text-slate-400 mt-0.5 whitespace-pre-wrap">{b.message}</div>
                  </td>
                  <td className="py-3 pr-4 font-mono-num text-[#F5C451] whitespace-nowrap">{b.recipientCount} users</td>
                  <td className="py-3 pr-4 font-mono-num text-emerald-400 whitespace-nowrap">{b.sentByAdminId}</td>
                  <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export function AdminSettingsTab({
  token,
  onNotice,
  onError,
  onConfigUpdated,
}: AdminPlansTabProps & { onConfigUpdated: () => void }) {
  const { isUrdu } = useLang();
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [easyQrDataUrl, setEasyQrDataUrl] = useState<string | null>(null);
  const [jazzQrDataUrl, setJazzQrDataUrl] = useState<string | null>(null);
  const [removeEasyQr, setRemoveEasyQr] = useState(false);
  const [removeJazzQr, setRemoveJazzQr] = useState(false);

  useEffect(() => {
    apiRequest<{ settings: PlatformSettings }>('/api/admin/settings', { token })
      .then((res) => setSettings(res.settings))
      .catch((e) => onError(e.message));
  }, [token]);

  const handleQrFile = async (method: 'Easypaisa' | 'JazzCash', file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file);
      if (method === 'Easypaisa') {
        setEasyQrDataUrl(dataUrl);
        setRemoveEasyQr(false);
      } else {
        setJazzQrDataUrl(dataUrl);
        setRemoveJazzQr(false);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Invalid QR code image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: PlatformSettings }>('/api/admin/settings', {
        method: 'PUT',
        token,
        body: {
          ...settings,
          easypaisaQrDataUrl: easyQrDataUrl ?? undefined,
          jazzCashQrDataUrl: jazzQrDataUrl ?? undefined,
          removeEasypaisaQr: removeEasyQr,
          removeJazzCashQr: removeJazzQr,
        },
      });
      setSettings(res.settings);
      setEasyQrDataUrl(null);
      setJazzQrDataUrl(null);
      setRemoveEasyQr(false);
      setRemoveJazzQr(false);
      onNotice('Payment methods and platform settings saved.');
      onConfigUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <div className="text-xs text-slate-400">Loading settings...</div>;

  const easyQrPreview = easyQrDataUrl
    ? easyQrDataUrl
    : !removeEasyQr && settings.easypaisaQrFile
      ? `/api/config/qr/easypaisa?v=${encodeURIComponent(settings.easypaisaQrFile)}`
      : null;

  const jazzQrPreview = jazzQrDataUrl
    ? jazzQrDataUrl
    : !removeJazzQr && settings.jazzCashQrFile
      ? `/api/config/qr/jazzcash?v=${encodeURIComponent(settings.jazzCashQrFile)}`
      : null;

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      {/* Dedicated Payment Methods Section: EasyPaisa & JazzCash ONLY */}
      <section className="glass-gold rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            {isUrdu ? 'ادائیگی کے طریقے (EasyPaisa اور JazzCash)' : 'Payment Methods (EasyPaisa & JazzCash Only)'}
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Only these two payment methods are active on the deposit page. Upload each QR code and enter the exact Account Holder Name and IBAN / Account Number.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* EasyPaisa Card */}
          <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-4 space-y-3">
            <div className="text-sm font-semibold text-[#F5C451]">EasyPaisa</div>
            <label className="block text-xs">
              <span className="text-slate-300">Account Holder Name</span>
              <input
                type="text"
                value={settings.easypaisaAccountName}
                onChange={(e) => setSettings({ ...settings, easypaisaAccountName: e.target.value })}
                className="mt-1 w-full rounded-xl bg-[#0F1D18] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-300">IBAN / Account Number</span>
              <input
                type="text"
                dir="ltr"
                value={settings.easypaisaAccountNumber}
                onChange={(e) => setSettings({ ...settings, easypaisaAccountNumber: e.target.value })}
                className="mt-1 w-full rounded-xl bg-[#0F1D18] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
              />
            </label>
            <div className="space-y-2 pt-1">
              <span className="block text-xs text-slate-300">EasyPaisa QR Code Image</span>
              <div className="flex items-center gap-3">
                <div className="w-24 h-24 rounded-xl bg-[#0F1D18] border border-[#1E362E] flex items-center justify-center overflow-hidden shrink-0">
                  {easyQrPreview ? (
                    <img src={easyQrPreview} alt="EasyPaisa QR Preview" className="w-full h-full object-contain bg-white p-1" />
                  ) : (
                    <QrCode className="w-7 h-7 text-slate-500" />
                  )}
                </div>
                <div className="space-y-2 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#142620] hover:bg-[#1E362E] text-emerald-300 font-medium">
                    Upload QR
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleQrFile('Easypaisa', e.target.files?.[0])}
                    />
                  </label>
                  {easyQrPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setEasyQrDataUrl(null);
                        setRemoveEasyQr(true);
                      }}
                      className="block text-red-300 hover:text-red-200 text-[11px]"
                    >
                      Remove QR
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* JazzCash Card */}
          <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-4 space-y-3">
            <div className="text-sm font-semibold text-[#F5C451]">JazzCash</div>
            <label className="block text-xs">
              <span className="text-slate-300">Account Holder Name</span>
              <input
                type="text"
                value={settings.jazzCashAccountName}
                onChange={(e) => setSettings({ ...settings, jazzCashAccountName: e.target.value })}
                className="mt-1 w-full rounded-xl bg-[#0F1D18] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-300">IBAN / Account Number</span>
              <input
                type="text"
                dir="ltr"
                value={settings.jazzCashAccountNumber}
                onChange={(e) => setSettings({ ...settings, jazzCashAccountNumber: e.target.value })}
                className="mt-1 w-full rounded-xl bg-[#0F1D18] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
              />
            </label>
            <div className="space-y-2 pt-1">
              <span className="block text-xs text-slate-300">JazzCash QR Code Image</span>
              <div className="flex items-center gap-3">
                <div className="w-24 h-24 rounded-xl bg-[#0F1D18] border border-[#1E362E] flex items-center justify-center overflow-hidden shrink-0">
                  {jazzQrPreview ? (
                    <img src={jazzQrPreview} alt="JazzCash QR Preview" className="w-full h-full object-contain bg-white p-1" />
                  ) : (
                    <QrCode className="w-7 h-7 text-slate-500" />
                  )}
                </div>
                <div className="space-y-2 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#142620] hover:bg-[#1E362E] text-emerald-300 font-medium">
                    Upload QR
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleQrFile('JazzCash', e.target.files?.[0])}
                    />
                  </label>
                  {jazzQrPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setJazzQrDataUrl(null);
                        setRemoveJazzQr(true);
                      }}
                      className="block text-red-300 hover:text-red-200 text-[11px]"
                    >
                      Remove QR
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* General Financial & Platform Limits */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="font-display text-lg font-semibold text-white">Commission, Limits & Support</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Active tiered referral schedule: PKR 300 &amp; 600 plans earn 5% one-time only; PKR 1,000–150,000 plans earn 3% one-time + 2% daily on credited ad rewards.
          </p>
        </div>

        <div className="rounded-xl bg-[#08120F] border border-[#1E362E] p-3.5 text-xs grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="text-slate-400">PKR 300 &amp; PKR 600 Plans</div>
            <div className="font-mono-num text-emerald-300 font-semibold mt-0.5">5% One-Time Only</div>
          </div>
          <div>
            <div className="text-slate-400">PKR 1,000 to PKR 150,000 Plans</div>
            <div className="font-mono-num text-[#F5C451] font-semibold mt-0.5">3% One-Time + 2% Daily (Ad Rewards)</div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="block">
            <span className="text-slate-300">Default Fallback Rate (0.05 = 5%, overridden by tiered rules)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              max="0.25"
              value={settings.referralCommissionRate}
              onChange={(e) => setSettings({ ...settings, referralCommissionRate: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
          </label>
          <label className="block">
            <span className="text-slate-300">Max Withdrawal / Daily Limit (PKR 20 – 10,000)</span>
            <input
              type="number"
              min="20"
              max="10000"
              value={settings.maxDailyWithdrawal}
              onChange={(e) => setSettings({ ...settings, maxDailyWithdrawal: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
          </label>
          <label className="block">
            <span className="text-slate-300">Minimum Deposit (PKR 300 – 150,000)</span>
            <input
              type="number"
              min="300"
              max="150000"
              value={settings.minDeposit}
              onChange={(e) => setSettings({ ...settings, minDeposit: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
          </label>
          <label className="block">
            <span className="text-slate-300">Maximum Deposit (PKR 300 – 150,000)</span>
            <input
              type="number"
              min="300"
              max="150000"
              value={settings.maxDeposit}
              onChange={(e) => setSettings({ ...settings, maxDeposit: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
          </label>
          <label className="block">
            <span className="text-slate-300">Minimum Withdrawal (PKR 20 – 10,000)</span>
            <input
              type="number"
              min="20"
              max="10000"
              value={settings.minWithdrawal}
              onChange={(e) => setSettings({ ...settings, minWithdrawal: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm font-mono-num text-white"
            />
          </label>
          <label className="block">
            <span className="text-slate-300">Offline Support Note</span>
            <input
              type="text"
              value={settings.supportStatusNote}
              onChange={(e) => setSettings({ ...settings, supportStatusNote: e.target.value })}
              className="mt-1 w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-2.5 text-sm text-white"
            />
          </label>
        </div>

        <label className="flex items-center gap-3 text-xs text-slate-200 cursor-pointer pt-2">
          <input
            type="checkbox"
            checked={settings.enforceRevenuePoolCap}
            onChange={(e) => setSettings({ ...settings, enforceRevenuePoolCap: e.target.checked })}
            className="accent-[#10B981] w-4 h-4"
          />
          Require verified ad revenue pool balance before crediting daily ad rewards (recommended safeguard).
        </label>

        <button
          type="submit"
          disabled={saving}
          className="px-6 py-3 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] text-[#08120F] font-semibold text-xs"
        >
          {saving ? 'Saving...' : 'Save Payment Methods & Settings'}
        </button>
      </section>

      {/* Real-time Admin Alert & Web Push (FCM) Settings */}
      <AdminAlertSettingsSection token={token} onNotice={onNotice} onError={onError} />
    </form>
  );
}

export function AdminAlertSettingsSection({
  token,
  onNotice,
  onError,
}: {
  token: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const { isUrdu } = useLang();
  const [alertSettings, setAlertSettings] = useState<AdminAlertSettings>({
    webPushEnabled: true,
    soundEnabled: true,
    alertDeposits: true,
    alertWithdrawals: true,
    alertSupport: true,
    fcmTokens: [],
  });
  const [logs, setLogs] = useState<AdminAlertLogEntry[]>([]);
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAlerts = async () => {
    try {
      const res = await apiRequest<{ settings: AdminAlertSettings }>('/api/admin/alerts/settings', { token });
      if (res.settings) setAlertSettings(res.settings);
      const logRes = await apiRequest<{ logs: AdminAlertLogEntry[] }>('/api/admin/alerts/logs', { token });
      setLogs(logRes.logs || []);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    loadAlerts();
  }, [token]);

  const updateSetting = async (key: keyof AdminAlertSettings, value: boolean) => {
    const next = { ...alertSettings, [key]: value };
    setAlertSettings(next);
    setSavingSettings(true);
    try {
      await apiRequest('/api/admin/alerts/settings', {
        method: 'PUT',
        token,
        body: next,
      });
      onNotice('Alert settings updated.');
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to update alert settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleEnableWebPush = async () => {
    setEnablingPush(true);
    try {
      const res = await setupAdminWebPush(token);
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setPermission(Notification.permission);
      }
      if (res.granted) {
        onNotice('Web Push Notifications (FCM) successfully registered on this browser!');
        await updateSetting('webPushEnabled', true);
        await loadAlerts();
      } else {
        onError(res.error || 'Failed to enable browser notifications.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Web Push activation failed.');
    } finally {
      setEnablingPush(false);
    }
  };

  const handleSendTestAlert = async () => {
    setSendingTest(true);
    try {
      await apiRequest('/api/admin/alerts/test', {
        method: 'POST',
        token,
      });
      if (alertSettings.soundEnabled) {
        playAlertChime();
      }
      onNotice('Test alert dispatched! Check your desktop/mobile notifications and in-app banner.');
      await loadAlerts();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to send test alert.');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <section className="glass-panel rounded-2xl p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#F5C451]" />
            <h2 className="font-display text-xl font-semibold text-white">
              {isUrdu ? 'ایڈمن الرٹ و نوٹیفکیشن سسٹم' : 'Admin Real-Time Alerts & Notification System'}
            </h2>
          </div>
          <p className="text-xs text-slate-300 mt-1 max-w-xl">
            {isUrdu
              ? 'صرف ویب پش اور براؤزر چائم الرٹس۔ رازداری کا مکمل تحفظ: کوئی فون نمبر، ایس ایم ایس یا واٹس ایپ استعمال نہیں ہوتا۔'
              : 'Web Push (FCM) & In-App Browser alerts only. 100% privacy-first: strictly no admin phone numbers, SMS gateways, WhatsApp, or external webhooks.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={sendingTest}
            onClick={handleSendTestAlert}
            className="px-4 py-2 rounded-xl bg-[#F5C451]/15 hover:bg-[#F5C451]/25 border border-[#F5C451]/40 text-[#F5C451] font-semibold text-xs transition-colors flex items-center gap-1.5"
          >
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            {sendingTest ? 'Sending...' : 'Send Test Alert'}
          </button>
        </div>
      </div>

      {/* Channel Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Web Push Card */}
        <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#142620] flex items-center justify-center text-emerald-400">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">FCM Web Push Notifications</h3>
                <div className="text-[11px] text-slate-400">Browser & Mobile Screen Notifications</div>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                permission === 'granted'
                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                  : permission === 'denied'
                    ? 'bg-red-500/15 text-red-400 border border-red-500/30'
                    : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
              }`}
            >
              {permission === 'granted' ? 'Active / Granted' : permission === 'denied' ? 'Blocked' : 'Needs Permission'}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Delivers high-priority notifications with sound and vibration even when the browser tab is minimized, with deep-links directly to Deposits, Withdrawals, or Support.
          </p>

          <div className="pt-2 border-t border-[#1E362E] flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={alertSettings.webPushEnabled}
                onChange={(e) => updateSetting('webPushEnabled', e.target.checked)}
                className="accent-[#10B981] w-4 h-4"
              />
              <span>Enable Web Push Delivery</span>
            </label>

            {permission !== 'granted' ? (
              <button
                type="button"
                disabled={enablingPush}
                onClick={handleEnableWebPush}
                className="px-3 py-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#04120D] text-xs font-semibold"
              >
                {enablingPush ? 'Requesting...' : 'Enable Web Push'}
              </button>
            ) : (
              <span className="text-[11px] text-emerald-400 font-mono-num flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Token Registered
              </span>
            )}
          </div>
        </div>

        {/* In-App Browser Audio / Chime Card */}
        <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#142620] flex items-center justify-center text-[#F5C451]">
                {alertSettings.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">In-App Audio Chime & Banner</h3>
                <div className="text-[11px] text-slate-400">Synthesized Web Audio Alert</div>
              </div>
            </div>
            <button
              type="button"
              onClick={playAlertChime}
              className="px-2.5 py-1 rounded-lg bg-[#142620] hover:bg-[#1E362E] text-xs text-[#F5C451] font-medium flex items-center gap-1"
            >
              <Volume2 className="w-3 h-3" /> Test Sound
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Plays an instant, luxury two-tone chime and pops up a real-time banner when new activity occurs while the Admin Panel is open.
          </p>

          <div className="pt-2 border-t border-[#1E362E] flex items-center justify-between gap-3">
            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={alertSettings.soundEnabled}
                onChange={(e) => updateSetting('soundEnabled', e.target.checked)}
                className="accent-[#10B981] w-4 h-4"
              />
              <span>In-App Audio Chime Sound</span>
            </label>
            <span className="text-[11px] font-mono-num text-slate-400">
              {alertSettings.soundEnabled ? 'Chime Active' : 'Muted'}
            </span>
          </div>
        </div>
      </div>

      {/* Individual Trigger Event Toggles */}
      <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-5 space-y-4">
        <div className="text-xs font-semibold text-slate-200">Instant Alert Trigger Events</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex items-start gap-3 p-3 rounded-xl bg-[#0B1713] border border-[#1E362E] cursor-pointer hover:border-[#2C5044] transition-colors">
            <input
              type="checkbox"
              checked={alertSettings.alertDeposits}
              onChange={(e) => updateSetting('alertDeposits', e.target.checked)}
              className="accent-[#10B981] w-4 h-4 mt-0.5"
            />
            <div className="text-xs">
              <div className="font-semibold text-white">Deposit Requests</div>
              <div className="text-slate-400 text-[11px] mt-0.5">Triggers on new TID submissions with user &amp; amount</div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 rounded-xl bg-[#0B1713] border border-[#1E362E] cursor-pointer hover:border-[#2C5044] transition-colors">
            <input
              type="checkbox"
              checked={alertSettings.alertWithdrawals}
              onChange={(e) => updateSetting('alertWithdrawals', e.target.checked)}
              className="accent-[#10B981] w-4 h-4 mt-0.5"
            />
            <div className="text-xs">
              <div className="font-semibold text-white">Withdrawal Requests</div>
              <div className="text-slate-400 text-[11px] mt-0.5">Triggers when users submit JazzCash/Easypaisa payouts</div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 rounded-xl bg-[#0B1713] border border-[#1E362E] cursor-pointer hover:border-[#2C5044] transition-colors">
            <input
              type="checkbox"
              checked={alertSettings.alertSupport}
              onChange={(e) => updateSetting('alertSupport', e.target.checked)}
              className="accent-[#10B981] w-4 h-4 mt-0.5"
            />
            <div className="text-xs">
              <div className="font-semibold text-white">Support Chats</div>
              <div className="text-slate-400 text-[11px] mt-0.5">Triggers on new customer tickets and chat replies</div>
            </div>
          </label>
        </div>
      </div>

      {/* Admin Alert Delivery Log */}
      <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-slate-200">
            Admin Alert Log ({logs.length})
          </div>
          <button
            type="button"
            onClick={loadAlerts}
            className="text-[11px] text-[#F5C451] hover:underline cursor-pointer"
          >
            Refresh Logs
          </button>
        </div>

        {logs.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">No alert events recorded yet.</div>
        ) : (
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs min-w-[600px]">
              <thead className="text-slate-400 border-b border-[#1E362E] sticky top-0 bg-[#08120F]">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Channel</th>
                  <th className="py-2 pr-3">Message Preview</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E362E]/70 font-mono-num text-[11px]">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-3 text-slate-400 whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                    <td className="py-2 pr-3 text-white font-sans font-medium whitespace-nowrap">
                      {log.eventType === 'deposit_request'
                        ? 'Deposit Request'
                        : log.eventType === 'withdrawal_request'
                          ? 'Withdrawal Request'
                          : log.eventType === 'support_message'
                            ? 'Support Chat'
                            : 'Test Alert'}
                    </td>
                    <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">
                      {log.channel === 'FCM_Web_Push' ? 'FCM Web Push' : 'In-App Banner'}
                    </td>
                    <td className="py-2 pr-3 text-slate-300 font-sans truncate max-w-xs">{log.message}</td>
                    <td className="py-2 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          log.status === 'delivered'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : log.status === 'queued'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-red-500/15 text-red-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

