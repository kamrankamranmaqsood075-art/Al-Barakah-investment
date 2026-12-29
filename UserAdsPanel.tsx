import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Play, X, AlertCircle } from 'lucide-react';
import type { AdCampaign, AdCompletionRecord } from '../shared/types.ts';
import { apiRequest, formatDateTime, formatPkr } from '../lib/api.ts';

interface AdSlotItem extends AdCampaign {
  slotKey: string;
  slotIndex: number;
  slotTotal: number;
  globalOrder: number;
  investmentId: string;
  planName: string;
  planTier: number;
  completedToday: boolean;
  cycleLocked: boolean;
  cycleRemainingMs: number;
  isNextInOrder: boolean;
  estimatedReward: number;
}

interface AdViewResponse {
  dateKey: string;
  hasActivePlan: boolean;
  activePlanSummary: Array<{
    id: string;
    planName: string;
    planTier: number;
    dailyAds: number;
    rewardPerAd: number;
    completedToday: number;
    cycleRemainingMs?: number;
    expiresAt: string;
  }>;
  dailyLimit: number;
  completedTodayCount: number;
  remainingToday: number;
  earnedToday: number;
  pendingPoolToday: number;
  totalEarned: number;
  enforceRevenuePoolCap: boolean;
  adRevenuePoolBalance: number;
  campaigns: AdSlotItem[];
  recentCompletions: AdCompletionRecord[];
}

interface UserAdsPanelProps {
  token: string;
  onGoToPlans: () => void;
  onUpdated: () => void;
  hideTopMetrics?: boolean;
}

const AD_PREVIEW_IMG = '/src/assets/images/ad_campaign_preview_1798463596686.jpg';

function formatCooldownShort(ms: number): string {
  const totalMins = Math.max(1, Math.ceil(ms / 60000));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export function UserAdsPanel({ token, onGoToPlans, onUpdated, hideTopMetrics = false }: UserAdsPanelProps) {
  const [data, setData] = useState<AdViewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Active ad viewer state
  const [viewingAd, setViewingAd] = useState<AdSlotItem | null>(null);
  const [viewToken, setViewToken] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [totalSeconds, setTotalSeconds] = useState(0);
  const [claiming, setClaiming] = useState(false);

  const loadAds = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AdViewResponse>('/api/user/ads', { token });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load daily ads.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAds();
  }, [token]);

  useEffect(() => {
    if (!viewingAd || secondsLeft <= 0) return;
    const t = setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [viewingAd, secondsLeft]);

  const startAd = async (ad: AdSlotItem) => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ viewToken: string; durationSeconds: number; rewardAmount: number }>(
        `/api/user/ads/${ad.id}/start`,
        {
          method: 'POST',
          token,
          body: {
            investmentId: ad.investmentId,
            slotIndex: ad.slotIndex,
          },
        }
      );
      setViewingAd({ ...ad, estimatedReward: res.rewardAmount });
      setViewToken(res.viewToken);
      setTotalSeconds(res.durationSeconds);
      setSecondsLeft(res.durationSeconds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start advertisement.');
    }
  };

  const claimReward = async () => {
    if (!viewingAd || !viewToken) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await apiRequest<{ completion: AdCompletionRecord; walletBalance: number }>(
        `/api/user/ads/${viewingAd.id}/complete`,
        { method: 'POST', token, body: { viewToken } }
      );
      if (res.completion.payoutStatus === 'credited') {
        setNotice(
          `Completed Ad #${viewingAd.slotIndex}/${viewingAd.slotTotal} (${viewingAd.planName}). ${formatPkr(res.completion.rewardAmount)} credited to your wallet.`
        );
      } else {
        setNotice(
          `Completed Ad #${viewingAd.slotIndex}/${viewingAd.slotTotal} (${viewingAd.planName}). Logged pending verified ad revenue pool funding (${formatPkr(res.completion.rewardAmount)}).`
        );
      }
      setViewingAd(null);
      setViewToken(null);
      await loadAds();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record ad completion.');
    } finally {
      setClaiming(false);
    }
  };

  if (loading && !data) {
    return <div className="glass-panel rounded-2xl p-6 text-sm text-slate-400">Loading daily advertising campaigns...</div>;
  }

  return (
    <div className="space-y-5">
      {!hideTopMetrics && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">Daily Advertising Tasks</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Complete each daily sponsor view in sequence for its full timer to record your reward.
              </p>
            </div>
            {data && (
              <div className="text-xs text-slate-300 font-mono-num">
                {data.dateKey} · Pool: <span className="text-[#F5C451]">{formatPkr(data.adRevenuePoolBalance)}</span>
              </div>
            )}
          </div>

          {data && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="glass-panel rounded-2xl p-4">
                <div className="text-[11px] text-slate-400">Completed Today</div>
                <div className="font-mono-num text-xl font-semibold text-emerald-400 mt-1">
                  {data.completedTodayCount} / {data.dailyLimit}
                </div>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <div className="text-[11px] text-slate-400">Remaining Today</div>
                <div className="font-mono-num text-xl font-semibold text-white mt-1">{data.remainingToday}</div>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <div className="text-[11px] text-slate-400">Earned Today</div>
                <div className="font-mono-num text-xl font-semibold text-[#F5C451] mt-1">{formatPkr(data.earnedToday)}</div>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <div className="text-[11px] text-slate-400">Total Ad Rewards</div>
                <div className="font-mono-num text-xl font-semibold text-white mt-1">{formatPkr(data.totalEarned)}</div>
              </div>
            </div>
          )}
        </>
      )}

      {data && data.activePlanSummary.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.activePlanSummary.map((plan) => (
            <div
              key={plan.id}
              className="rounded-xl bg-[#0F1D18]/90 border border-[#1E362E] px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{plan.planName}</div>
                <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
                  {plan.completedToday} / {plan.dailyAds} ads today · {formatPkr(plan.rewardPerAd)}/ad
                </div>
              </div>
              {plan.cycleRemainingMs && plan.cycleRemainingMs > 0 ? (
                <span className="text-[11px] font-mono-num text-amber-300 whitespace-nowrap">
                  24h cycle: {formatCooldownShort(plan.cycleRemainingMs)}
                </span>
              ) : (
                <span className="text-[11px] font-medium text-emerald-400 whitespace-nowrap">
                  {plan.completedToday >= plan.dailyAds ? 'Done Today' : 'Ready'}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {data?.enforceRevenuePoolCap && data.adRevenuePoolBalance <= 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 text-xs text-amber-100 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <p>
            Verified ad revenue pool balance is currently PKR 0. Completed views are recorded and queued to settle automatically once administration logs verified sponsor revenue.
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-3 text-xs text-emerald-100">
          {notice}
        </div>
      )}

      {data && !data.hasActivePlan ? (
        <div className="glass-panel rounded-2xl p-6 text-center space-y-3">
          <h3 className="font-display text-lg font-semibold text-white">No active VIP plan yet</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Activate any of the 20 VIP plans (starting from PKR 300) to unlock your daily sponsored advertising tasks and rewards.
          </p>
          <button
            type="button"
            onClick={onGoToPlans}
            className="px-6 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120D] font-semibold text-sm transition-colors"
          >
            Browse 20 VIP Plans
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {data?.campaigns.map((ad) => (
            <article
              key={ad.slotKey}
              className={`glass-panel rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                ad.isNextInOrder ? 'border border-[#10B981]/60 ring-1 ring-[#10B981]/25' : ''
              }`}
            >
              <div className="relative h-36 overflow-hidden">
                {!imgFailed ? (
                  <img
                    src={AD_PREVIEW_IMG}
                    alt={ad.title}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover opacity-75"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F2C22] to-[#1A160B]" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F1D18] via-[#0F1D18]/45 to-transparent" />
                <div className="relative z-10 h-full p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#F5C451] font-medium truncate">
                      #{ad.globalOrder} · {ad.planName} (Ad {ad.slotIndex}/{ad.slotTotal})
                    </span>
                    <span className="text-slate-300 font-mono-num shrink-0">{ad.durationSeconds}s</span>
                  </div>
                  <div>
                    <div className="text-[11px] text-emerald-300/90 font-medium">{ad.category}</div>
                    <h3 className="font-display text-base font-semibold text-white leading-snug">{ad.title}</h3>
                  </div>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>Sponsor: {ad.sponsorName}</span>
                    {ad.isNextInOrder && (
                      <span className="text-emerald-400 font-semibold">Next in Queue</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 mt-1 line-clamp-2">{ad.description}</p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#1E362E]">
                  <div>
                    <div className="text-[11px] text-slate-400">Ad #{ad.slotIndex} Reward</div>
                    <div className="font-mono-num text-sm font-semibold text-[#F5C451]">
                      {formatPkr(ad.estimatedReward)}
                    </div>
                  </div>
                  {ad.completedToday ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" /> Completed
                    </span>
                  ) : ad.cycleLocked ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono-num text-amber-300">
                      <Clock className="w-3.5 h-3.5" /> 24h ({formatCooldownShort(ad.cycleRemainingMs)})
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={(data?.remainingToday ?? 0) <= 0}
                      onClick={() => startAd(ad)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#04120D] text-xs font-semibold transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" /> Watch Ad #{ad.slotIndex}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Recent Completions */}
      {data && data.recentCompletions.length > 0 && (
        <div className="glass-panel rounded-2xl p-5">
          <h3 className="font-display text-base font-semibold text-white mb-3">Recent Completed Ads</h3>
          <div className="divide-y divide-[#1E362E]">
            {data.recentCompletions.slice(0, 8).map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="text-slate-100 font-medium truncate">
                    {c.adTitle}
                    {typeof c.slotIndex === 'number' ? ` · Ad #${c.slotIndex}` : ''}
                  </div>
                  <div className="text-slate-400 font-mono-num text-[11px]">
                    {formatDateTime(c.completedAt)} · {c.payoutStatus === 'credited' ? 'Credited' : 'Pending Pool'}
                  </div>
                </div>
                <div className="font-mono-num text-[#F5C451] font-medium whitespace-nowrap">
                  +{formatPkr(c.rewardAmount)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Countdown Viewer Modal */}
      {viewingAd && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#0B1612] border border-[#1E362E] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-[#F5C451]">
                  {viewingAd.planName} · Ad #{viewingAd.slotIndex} of {viewingAd.slotTotal} · {viewingAd.sponsorName}
                </div>
                <h3 className="font-display text-xl font-semibold text-white mt-0.5">{viewingAd.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setViewingAd(null);
                  setViewToken(null);
                }}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden border border-[#1E362E] relative h-44 flex items-end">
              {!imgFailed ? (
                <img
                  src={AD_PREVIEW_IMG}
                  alt={viewingAd.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#0E2B21] to-[#1A160B]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
              <div className="relative z-10 p-4">
                <p className="text-xs text-slate-200 leading-relaxed">{viewingAd.description}</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="w-3.5 h-3.5 text-[#F5C451]" />
                  {secondsLeft > 0 ? `Keep open for ${secondsLeft}s` : 'Timer complete — ready to record'}
                </span>
                <span className="font-mono-num text-emerald-400 font-semibold">
                  {formatPkr(viewingAd.estimatedReward)}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#12221D] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#10B981] to-[#F5C451] transition-all duration-500"
                  style={{
                    width: `${totalSeconds > 0 ? Math.min(100, ((totalSeconds - secondsLeft) / totalSeconds) * 100) : 100}%`,
                  }}
                />
              </div>
            </div>

            <button
              type="button"
              disabled={secondsLeft > 0 || claiming}
              onClick={claimReward}
              className="w-full h-12 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] disabled:opacity-40 text-[#08120F] font-semibold text-sm transition-colors"
            >
              {claiming
                ? 'Verifying...'
                : secondsLeft > 0
                  ? `Viewing (${secondsLeft}s)`
                  : 'Complete & Claim Reward'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
