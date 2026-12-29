import React, { useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { InvestmentRecord, PublicConfig, VipPlan } from '../shared/types.ts';
import { formatPkr } from '../lib/api.ts';
import { useLang } from '../lib/i18n.tsx';
import { DepositFlow } from './DepositFlow.tsx';

interface UserVipPlansProps {
  token: string;
  config: PublicConfig;
  plans: VipPlan[];
  walletBalance: number;
  investmentHistory: InvestmentRecord[];
  onUpdated: () => void;
}

const BANNER_IMG = '/src/assets/images/vip_banner_gold_1798463596687.jpg';

export function UserVipPlans({
  token,
  config,
  plans,
  walletBalance,
  investmentHistory,
  onUpdated,
}: UserVipPlansProps) {
  const { isUrdu } = useLang();
  const [tierFilter, setTierFilter] = useState<'all' | 'starter' | 'growth' | 'executive'>('all');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bannerFailed, setBannerFailed] = useState(false);

  const filteredPlans = useMemo(() => {
    const sorted = [...plans].sort((a, b) => a.tier - b.tier);
    if (tierFilter === 'starter') return sorted.filter((p) => p.tier <= 6);
    if (tierFilter === 'growth') return sorted.filter((p) => p.tier >= 7 && p.tier <= 13);
    if (tierFilter === 'executive') return sorted.filter((p) => p.tier >= 14);
    return sorted;
  }, [plans, tierFilter]);

  const activeByPlanId = useMemo(() => {
    const map = new Map<string, InvestmentRecord>();
    for (const inv of investmentHistory) {
      if (inv.status === 'active' && !map.has(inv.planId)) map.set(inv.planId, inv);
    }
    return map;
  }, [investmentHistory]);

  const expiredByPlanId = useMemo(() => {
    const map = new Map<string, InvestmentRecord>();
    for (const inv of investmentHistory) {
      if (inv.status === 'expired' && !activeByPlanId.has(inv.planId) && !map.has(inv.planId)) {
        map.set(inv.planId, inv);
      }
    }
    return map;
  }, [investmentHistory, activeByPlanId]);

  return (
    <div className="space-y-6">
      {/* Banner Header */}
      <div className="relative rounded-3xl overflow-hidden border border-[#1E362E] min-h-[160px] flex items-end">
        {!bannerFailed ? (
          <img
            src={BANNER_IMG}
            alt="Emerald glass and gold ridges representing VIP investment tiers"
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B231B] to-[#1A160B]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#060D0B]/95 via-[#060D0B]/75 to-[#060D0B]/40" />
        <div className="relative z-10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4 w-full">
          <div>
            <p className="text-xs text-[#F5C451] font-medium">
              {isUrdu
                ? '20 VIP پلانز · PKR 300 و 600: 5% یکمشت · PKR 1,000 تا 150,000: 3% یکمشت + 2% روزانہ ریفرل'
                : '20 VIP Plans · PKR 300 & 600: 5% One-Time · PKR 1,000–150,000: 3% One-Time + 2% Daily'}
            </p>
            <h2 className={`font-display text-2xl sm:text-3xl font-semibold text-white mt-1 ${isUrdu ? 'font-urdu' : ''}`}>
              {isUrdu ? 'VIP انویسٹمنٹ پلانز' : 'VIP Investment Plans'}
            </h2>
            <p className={`text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl ${isUrdu ? 'font-urdu text-right' : ''}`} dir={isUrdu ? 'rtl' : 'ltr'}>
              {isUrdu
                ? 'PKR 300 سے PKR 150,000 تک دستیاب 20 VIP پلانز میں سے کسی کا انتخاب کریں۔ تمام متوقع انعامات تصدیق شدہ اشتہاری آمدنی کی دستیابی پر مبنی ہیں۔'
                : 'Choose from 20 VIP plans strictly ranging from PKR 300 to PKR 150,000. Projected rewards are calculated automatically and depend on verified advertising revenue availability.'}
            </p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <div className="text-[11px] text-slate-400">
              {isUrdu ? 'دستیاب والٹ بیلنس' : 'Available Wallet'}
            </div>
            <div className="font-mono-num text-xl font-semibold text-[#F5C451]">{formatPkr(walletBalance)}</div>
          </div>
        </div>
      </div>

      {/* Notices */}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-3 text-sm text-emerald-100 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs text-emerald-300 hover:text-white shrink-0">
            {isUrdu ? 'بند کریں' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Honest Disclosure */}
      <div className="rounded-xl bg-[#0D1A15] border border-[#1E362E] px-4 py-3 flex items-start gap-3 text-xs text-slate-300">
        <ShieldAlert className="w-4 h-4 text-[#F5C451] shrink-0 mt-0.5" />
        <p className={isUrdu ? 'font-urdu text-right w-full' : ''} dir={isUrdu ? 'rtl' : 'ltr'}>
          {isUrdu
            ? `روزانہ اشتہاری انعامات پلیٹ فارم کی تصدیق شدہ اشتہاری آمدنی سے منسلک ہیں${config.enforceRevenuePoolCap ? ` (موجودہ تصدیق شدہ پول: ${formatPkr(config.adRevenuePoolBalance)})` : ''}۔`
            : `All daily advertising reward payouts are backed by verified platform advertising revenue${config.enforceRevenuePoolCap ? ` (current verified pool: ${formatPkr(config.adRevenuePoolBalance)}).` : '.'} Projected totals reflect maximum campaign earnings over the full plan duration and are not guaranteed passive income.`}
        </p>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: 'all', label: isUrdu ? `تمام ${plans.length} پلانز` : `All ${plans.length} Plans` },
          { key: 'starter', label: 'VIP 1 – 6' },
          { key: 'growth', label: 'VIP 7 – 13' },
          { key: 'executive', label: 'VIP 14 – 20' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTierFilter(item.key as typeof tierFilter)}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tierFilter === item.key
                ? 'bg-[#10B981] text-[#04120D]'
                : 'bg-[#0F1D18] border border-[#1E362E] text-slate-300 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 20 Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredPlans.map((plan) => {
          const totalProjected =
            plan.totalReturn ??
            Math.round((plan.dailyAds * plan.rewardPerAd * plan.durationDays + Number.EPSILON) * 100) / 100;
          const dailyReward =
            Math.round((totalProjected / Math.max(1, plan.durationDays) + Number.EPSILON) * 100) / 100;
          const oneTimeRate = plan.amount < 1000 ? 0.05 : 0.03;
          const dailyRate = plan.amount < 1000 ? 0 : 0.02;
          const referralCommission = plan.amount * oneTimeRate;
          const activeInv = activeByPlanId.get(plan.id);
          const expiredInv = expiredByPlanId.get(plan.id);

          return (
            <article
              key={plan.id}
              className={`rounded-2xl p-5 flex flex-col justify-between transition-colors ${
                activeInv ? 'glass-gold' : 'glass-panel hover:border-[#2C5044]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">{plan.name}</h3>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {activeInv ? (
                        <span className="text-[#F5C451] font-medium">
                          {isUrdu ? 'فعال' : 'Active'} · {new Date(activeInv.expiresAt).toLocaleDateString()}
                        </span>
                      ) : expiredInv ? (
                        <span className="text-slate-400">{isUrdu ? 'مدت ختم · قابلِ تجدید نہیں' : 'Expired · Cannot be repurchased'}</span>
                      ) : plan.active ? (
                        <span className="text-emerald-400">{isUrdu ? 'دستیاب' : 'Available'}</span>
                      ) : (
                        <span className="text-red-300">{isUrdu ? 'ایڈمن کی طرف سے بند' : 'Paused by Admin'}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono-num text-xl font-semibold text-[#F5C451]">
                      {formatPkr(plan.amount)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {plan.durationDays} {isUrdu ? 'دن' : 'days'}
                    </div>
                  </div>
                </div>

                {/* Spec Rows */}
                <dl className="mt-4 pt-4 border-t border-[#1E362E] grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs">
                  <div>
                    <dt className="text-slate-400">{isUrdu ? 'روزانہ اشتہارات' : 'Daily Ads'}</dt>
                    <dd className="font-mono-num text-slate-100 font-medium mt-0.5">{plan.dailyAds} ads/day</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">{isUrdu ? 'فی اشتہار انعام' : 'Reward Per Ad'}</dt>
                    <dd className="font-mono-num text-slate-100 font-medium mt-0.5">{formatPkr(plan.rewardPerAd)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">{isUrdu ? 'روزانہ انعام' : 'Daily Reward'}</dt>
                    <dd className="font-mono-num text-emerald-400 font-medium mt-0.5">{formatPkr(dailyReward)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">{isUrdu ? 'کل متوقع' : 'Total Projected'}</dt>
                    <dd className="font-mono-num text-[#F5C451] font-medium mt-0.5">{formatPkr(totalProjected)}</dd>
                  </div>
                  <div className="col-span-2 flex items-center justify-between pt-2 border-t border-[#1E362E]/70">
                    <dt className="text-slate-400">
                      {isUrdu
                        ? `یکمشت ریفرل کمیشن (${Math.round(oneTimeRate * 100)}%)`
                        : `One-Time Referral Bonus (${Math.round(oneTimeRate * 100)}%)`}
                    </dt>
                    <dd className="font-mono-num text-emerald-300 font-medium">{formatPkr(referralCommission)}</dd>
                  </div>
                  <div className="col-span-2 flex items-center justify-between pt-1.5 border-t border-[#1E362E]/40">
                    <dt className="text-slate-400">
                      {isUrdu ? 'روزانہ ریفرل (اشتہاری انعام)' : 'Daily Referral (Ad Rewards)'}
                    </dt>
                    <dd className={`font-mono-num font-medium ${dailyRate > 0 ? 'text-[#F5C451]' : 'text-slate-400'}`}>
                      {dailyRate > 0
                        ? isUrdu
                          ? `${Math.round(dailyRate * 100)}% روزانہ`
                          : `${Math.round(dailyRate * 100)}% daily`
                        : isUrdu
                          ? 'صرف یکمشت'
                          : 'One-time only'}
                    </dd>
                  </div>
                </dl>
              </div>

              <button
                type="button"
                disabled={!plan.active || Boolean(expiredInv)}
                onClick={() => {
                  setNotice(null);
                  setSelectedPlanId(plan.id);
                }}
                className="mt-5 w-full h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#04120D] font-semibold text-xs transition-colors"
              >
                {activeInv
                  ? isUrdu
                    ? 'مزید سلاٹ فعال کریں'
                    : 'Activate Another Slot'
                  : expiredInv
                    ? isUrdu
                      ? 'قابلِ تجدید نہیں'
                      : 'Expired (Cannot Repurchase)'
                    : isUrdu
                      ? 'ڈپازٹ کریں اور پلان فعال کریں'
                      : 'Deposit & Activate Plan'}
              </button>
            </article>
          );
        })}
      </div>

      {/* Reusable Bilingual Deposit Flow Modal */}
      {selectedPlanId && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0B1612] border border-[#1E362E] p-6">
            <DepositFlow
              token={token}
              config={config}
              plans={plans}
              walletBalance={walletBalance}
              initialPlanId={selectedPlanId}
              isModal
              onClose={() => setSelectedPlanId(null)}
              onSubmitted={(msg) => {
                setNotice(msg);
                setSelectedPlanId(null);
                onUpdated();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
