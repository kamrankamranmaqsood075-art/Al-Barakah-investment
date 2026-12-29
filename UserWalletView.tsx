import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock, Image as ImageIcon, Lock, Users, X } from 'lucide-react';
import type { PaymentMethod, PublicConfig, UserDashboardPayload, VipPlan } from '../shared/types.ts';
import { apiRequest, formatCountdownHms, formatDateTime, formatPkr, screenshotUrl } from '../lib/api.ts';
import { useLang } from '../lib/i18n.tsx';
import { DepositFlow } from './DepositFlow.tsx';

interface UserWalletViewProps {
  token: string;
  config: PublicConfig;
  plans: VipPlan[];
  dashboard: UserDashboardPayload;
  onUpdated: () => void;
  onGoToPlans: () => void;
  initialMode?: 'deposit' | 'withdraw';
  modeNonce?: number;
}

export function UserWalletView({
  token,
  config,
  plans,
  dashboard,
  onUpdated,
  initialMode = 'deposit',
  modeNonce = 0,
}: UserWalletViewProps) {
  const { isUrdu } = useLang();
  const {
    user,
    deposits,
    withdrawals,
    withdrawnToday,
    remainingDailyWithdrawal,
    withdrawalCooldown,
    withdrawalGate,
  } = dashboard;
  const [walletMode, setWalletMode] = useState<'deposit' | 'withdraw'>(initialMode);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const unlockedSyncRef = useRef(false);

  useEffect(() => {
    setWalletMode(initialMode);
  }, [initialMode, modeNonce]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const hasPendingWithdrawal = Boolean(withdrawalCooldown?.hasPending);
  const unlockTimeMs = withdrawalCooldown?.unlockTimeMs ?? null;
  const isCooldownActive = Boolean(unlockTimeMs && nowMs < unlockTimeMs);
  const completedWithdrawals = withdrawalGate?.completedWithdrawals ?? 0;
  const freeWithdrawalLimit = withdrawalGate?.freeLimit ?? 5;
  const referralBlocked = Boolean(withdrawalGate && !withdrawalGate.canWithdrawByReferralRule);
  const referralUnlockedForNext = Boolean(
    withdrawalGate?.referralRequired && withdrawalGate?.referralUnlocked
  );

  // Sync dashboard once the 24-hour post-approval timer hits 00:00:00
  useEffect(() => {
    if (unlockTimeMs && nowMs >= unlockTimeMs && !unlockedSyncRef.current) {
      unlockedSyncRef.current = true;
      onUpdated();
    }
    if (unlockTimeMs && nowMs < unlockTimeMs) {
      unlockedSyncRef.current = false;
    }
  }, [unlockTimeMs, nowMs, onUpdated]);

  const [editingPayout, setEditingPayout] = useState(!user.payoutDetails);
  const [holderName, setHolderName] = useState(user.payoutDetails?.accountHolderName ?? user.fullName);
  const [method, setMethod] = useState<PaymentMethod>(user.payoutDetails?.paymentMethod ?? 'Easypaisa');
  const [accountNumber, setAccountNumber] = useState(user.payoutDetails?.mobileAccountNumber ?? user.mobileNumber);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const handleSavePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/user/payout-details', {
        method: 'POST',
        token,
        body: {
          accountHolderName: holderName,
          paymentMethod: method,
          mobileAccountNumber: accountNumber,
        },
      });
      setEditingPayout(false);
      setNotice(isUrdu ? 'پے آؤٹ اکاؤنٹ کی تفصیلات محفوظ ہو گئیں۔' : 'Payout account details saved.');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save payout details.');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasPendingWithdrawal || isCooldownActive || referralBlocked) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/user/withdrawals', {
        method: 'POST',
        token,
        body: { amount: Number(withdrawAmount) },
      });
      setWithdrawAmount('');
      setNotice(
        isUrdu
          ? 'ودڈرا کی درخواست جمع ہو گئی ہے۔ ایڈمن کی منظوری کے بعد 24 گھنٹے کا ٹائمر شروع ہو جائے گا۔'
          : 'Withdrawal request submitted. Once approved by admin, a 24-hour cooldown timer will begin.'
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit withdrawal.');
    } finally {
      setBusy(false);
    }
  };

  const renderDepositStatus = (status: 'pending' | 'approved' | 'rejected') => {
    if (status === 'pending') {
      return <span className="font-semibold text-emerald-400">{isUrdu ? 'Pending · زیرِ جائزہ' : 'Pending'}</span>;
    }
    if (status === 'approved') {
      return <span className="font-semibold text-[#F5C451] tracking-wide">SUCCESS</span>;
    }
    return <span className="font-semibold text-red-400">{isUrdu ? 'مسترد' : 'Rejected'}</span>;
  };

  const withdrawDisabled =
    busy ||
    !user.payoutDetails ||
    user.walletBalance < config.minWithdrawal ||
    hasPendingWithdrawal ||
    isCooldownActive ||
    referralBlocked;

  return (
    <div className="space-y-6">
      {/* Wallet Hero Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-gold rounded-2xl p-5 md:col-span-2 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs text-[#F5C451]">
                {isUrdu ? 'دستیاب والٹ بیلنس' : 'Available Wallet Balance'}
              </div>
              <div className="font-mono-num text-3xl sm:text-4xl font-semibold text-white mt-1">
                {formatPkr(user.walletBalance)}
              </div>
              <div className="text-xs text-slate-400 mt-1.5">
                {isUrdu ? 'زیرِ التواء ودڈرا میں محفوظ' : 'Reserved in pending withdrawals'}:{' '}
                <span className="font-mono-num text-slate-200">{formatPkr(user.reservedBalance)}</span>
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#08120F] border border-[#1E362E]">
              <button
                type="button"
                onClick={() => setWalletMode('deposit')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  walletMode === 'deposit' ? 'bg-[#10B981] text-[#04120D]' : 'text-slate-300 hover:text-white'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" /> {isUrdu ? 'ڈپازٹ' : 'Deposit'}
              </button>
              <button
                type="button"
                onClick={() => setWalletMode('withdraw')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  walletMode === 'withdraw' ? 'bg-[#F5C451] text-[#08120F]' : 'text-slate-300 hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" /> {isUrdu ? 'ودڈرا' : 'Withdraw'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-white/10 text-xs">
            <div>
              <div className="text-slate-400">{isUrdu ? 'آج کا ودڈرا' : 'Withdrawn Today'}</div>
              <div className="font-mono-num text-white font-medium mt-0.5">{formatPkr(withdrawnToday)}</div>
            </div>
            <div>
              <div className="text-slate-400">{isUrdu ? 'آج باقی حد' : 'Remaining Today'}</div>
              <div className="font-mono-num text-emerald-400 font-medium mt-0.5">{formatPkr(remainingDailyWithdrawal)}</div>
            </div>
            <div>
              <div className="text-slate-400">{isUrdu ? 'مکمل ودڈرا' : 'Approved Withdrawals'}</div>
              <div className="font-mono-num text-white font-medium mt-0.5">
                {completedWithdrawals}{' '}
                <span className="text-[10px] text-slate-400">
                  ({completedWithdrawals < freeWithdrawalLimit ? `${completedWithdrawals}/${freeWithdrawalLimit} free` : referralBlocked ? 'Referral needed' : '1 unlocked'})
                </span>
              </div>
            </div>
            <div>
              <div className="text-slate-400">{isUrdu ? 'ودڈرا رول' : 'Withdrawal Rule'}</div>
              <div className="font-mono-num text-[#F5C451] font-medium mt-0.5">
                {isUrdu ? '24 گھنٹے + 5 کے بعد VIP 1 ریفرل' : '24h Cooldown · VIP 1 Ref after 5'}
              </div>
            </div>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="text-xs text-slate-400">{isUrdu ? 'محفوظ پے آؤٹ اکاؤنٹ' : 'Saved Payout Account'}</div>
            {user.payoutDetails && !editingPayout ? (
              <div className="mt-2 space-y-1">
                <div className="text-sm font-semibold text-white">{user.payoutDetails.accountHolderName}</div>
                <div className="text-xs text-[#F5C451]">
                  {user.payoutDetails.paymentMethod === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'}
                </div>
                <div dir="ltr" className="font-mono-num text-sm text-emerald-400">
                  {user.payoutDetails.mobileAccountNumber}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 mt-1">
                {isUrdu
                  ? 'ودڈرا کے لیے EasyPaisa یا JazzCash اکاؤنٹ محفوظ کریں۔'
                  : 'Save your EasyPaisa or JazzCash details once to enable withdrawal requests.'}
              </p>
            )}
          </div>
          {!editingPayout && (
            <button
              type="button"
              onClick={() => {
                setWalletMode('withdraw');
                setEditingPayout(true);
              }}
              className="w-full py-2 rounded-lg bg-[#142620] hover:bg-[#1B332B] text-xs font-medium text-slate-200 transition-colors"
            >
              {isUrdu ? 'پے آؤٹ اکاؤنٹ تبدیل کریں' : 'Update Payout Details'}
            </button>
          )}
        </div>
      </div>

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

      {/* Primary Action Panel: Deposit Section OR Withdrawal Section */}
      {walletMode === 'deposit' ? (
        <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <span>
              {isUrdu
                ? 'ڈپازٹ پر کوئی پابندی نہیں ہے۔ آپ کسی بھی وقت نیا ڈپازٹ کر سکتے ہیں۔'
                : 'Deposits are completely unrestricted — you can submit deposits at any time without cooldown.'}
            </span>
          </div>
          <DepositFlow
            token={token}
            config={config}
            plans={plans}
            walletBalance={user.walletBalance}
            onSubmitted={(msg) => {
              setNotice(msg);
              setError(null);
              onUpdated();
            }}
          />
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {editingPayout && (
            <form onSubmit={handleSavePayout} className="glass-panel rounded-2xl p-5 space-y-4">
              <h3 className="font-display text-lg font-semibold text-white">
                {isUrdu ? 'پے آؤٹ اکاؤنٹ کی تفصیلات' : 'Payout Account Details'}
              </h3>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">
                  {isUrdu ? 'اکاؤنٹ ہولڈر کا نام' : 'Account Holder Name'}
                </label>
                <input
                  type="text"
                  required
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#10B981]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">
                  {isUrdu ? 'ادائیگی کا طریقہ' : 'Payment Method'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Easypaisa', 'JazzCash'] as PaymentMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`h-10 rounded-xl text-xs font-medium border ${
                        method === m
                          ? 'bg-[#10B981]/20 border-[#10B981] text-white'
                          : 'bg-[#08120F] border-[#1E362E] text-slate-400'
                      }`}
                    >
                      {m === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">
                  {isUrdu ? 'موبائل اکاؤنٹ نمبر' : 'Mobile Account Number'}
                </label>
                <input
                  type="tel"
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-2.5 text-sm font-mono-num text-white focus:outline-none focus:border-[#10B981]"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120D] font-semibold text-xs"
                >
                  {isUrdu ? 'تفصیلات محفوظ کریں' : 'Save Payout Details'}
                </button>
                {user.payoutDetails && (
                  <button
                    type="button"
                    onClick={() => setEditingPayout(false)}
                    className="px-4 h-11 rounded-xl bg-[#142620] text-xs text-slate-300"
                  >
                    {isUrdu ? 'منسوخ' : 'Cancel'}
                  </button>
                )}
              </div>
            </form>
          )}

          <form onSubmit={handleWithdraw} className={`glass-panel rounded-2xl p-5 space-y-4 ${editingPayout ? '' : 'lg:col-span-2'}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  {isUrdu ? 'ودڈرا کی درخواست' : 'Request Withdrawal'}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isUrdu
                    ? `کم از کم ${formatPkr(config.minWithdrawal)} تا زیادہ سے زیادہ ${formatPkr(config.maxDailyWithdrawal)}۔ 24 گھنٹے میں صرف ایک بار ودڈرا لگایا جا سکتا ہے۔`
                    : `Withdrawal Limits: Min ${formatPkr(config.minWithdrawal)} to Max ${formatPkr(config.maxDailyWithdrawal)}. One withdrawal every 24 hours after admin approval.`}
                </p>
              </div>
              <ArrowUpRight className="w-5 h-5 text-[#F5C451] shrink-0" />
            </div>

            {/* Active Post-Approval 24-Hour Timer OR Pending Withdrawal Lock */}
            {hasPendingWithdrawal && (
              <div className="rounded-xl bg-amber-500/10 border border-[#F5C451]/40 p-4 flex items-start gap-3 text-xs text-amber-100">
                <Lock className="w-4 h-4 text-[#F5C451] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-[#F5C451]">
                    {isUrdu ? 'ودڈرا کی درخواست زیرِ التواء ہے' : 'Withdrawal Pending Admin Approval'}
                  </div>
                  <p className="text-slate-300 leading-relaxed">
                    {isUrdu
                      ? `آپ کی ${formatPkr(withdrawalCooldown.pendingAmount)} کی درخواست ایڈمن کے پاس منظوری کے لیے موجود ہے۔ منظوری کے بعد 24 گھنٹے کا ٹائمر شروع ہو گا۔`
                      : `Your request for ${formatPkr(withdrawalCooldown.pendingAmount)} is awaiting admin approval. The 24-hour cooldown timer will begin once approved.`}
                  </p>
                </div>
              </div>
            )}

            {!hasPendingWithdrawal && isCooldownActive && unlockTimeMs && (
              <div className="rounded-xl bg-[#08120F] border-2 border-[#F5C451]/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3 text-xs">
                  <div className="p-2 rounded-lg bg-[#F5C451]/15 text-[#F5C451] shrink-0">
                    <Clock className="w-5 h-5 animate-pulse" />
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold text-[#F5C451]">
                      {isUrdu ? '24 گھنٹے ودڈرا ٹائمر فعال ہے' : '24-Hour Post-Approval Withdrawal Timer Active'}
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {isUrdu
                        ? 'ایڈمن کی طرف سے ودڈرا اپروو ہونے کے بعد 24 گھنٹے کا ٹائمر شروع ہو چکا ہے۔ ٹائمر مکمل ہونے تک ودڈرا بٹن بند رہے گا۔'
                        : 'Your previous withdrawal was approved. Each user can withdraw once every 24 hours; the Withdraw button remains disabled until this timer finishes.'}
                    </p>
                    {withdrawalCooldown.lastApprovedAt && (
                      <div className="text-[11px] font-mono-num text-slate-400">
                        Approved: {formatDateTime(withdrawalCooldown.lastApprovedAt)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-left sm:text-right bg-[#0D1E18] border border-[#1E362E] px-4 py-2.5 rounded-xl">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    {isUrdu ? 'باقی وقت' : 'Next Withdrawal In'}
                  </div>
                  <div className="font-mono-num text-2xl font-bold text-[#F5C451] mt-0.5">
                    {formatCountdownHms(unlockTimeMs, nowMs)}
                  </div>
                </div>
              </div>
            )}

            {!hasPendingWithdrawal && referralBlocked && (
              <div className="rounded-xl bg-amber-500/12 border-2 border-[#F5C451]/55 p-4 flex items-start gap-3 text-xs text-amber-100">
                <Users className="w-5 h-5 text-[#F5C451] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-[#F5C451]">
                    {isUrdu
                      ? `ودڈرا #${completedWithdrawals + 1} کھولنے کے لیے VIP 1 ریفرل ضروری ہے`
                      : `New VIP 1 Referral Required (Withdrawal #${completedWithdrawals + 1})`}
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {isUrdu
                      ? `آپ اپنے ابتدائی ${freeWithdrawalLimit} ودڈرا مکمل کر چکے ہیں۔ 5 ودڈرا کے بعد، اگلا ودڈرا کھولنے کے لیے 1 نیا VIP 1 (یا اس سے اوپر) ریفرل ضروری ہے جس کا ڈپازٹ ایڈمن سے منظور شدہ ہو۔ منظور ہونے پر 1 ودڈرا کھل جائے گا اور اس کے مکمل ہونے کے بعد اگلے ودڈرا کے لیے دوبارہ نیا ریفرل درکار ہوگا۔`
                      : `You have completed ${completedWithdrawals} withdrawals. After ${freeWithdrawalLimit} withdrawals, 1 new VIP 1 (or higher) referral with an admin-approved deposit is required to unlock your next withdrawal. Once approved, 1 withdrawal unlocks and resets after completion.`}
                  </p>
                </div>
              </div>
            )}

            {!hasPendingWithdrawal && referralUnlockedForNext && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3.5 flex items-start gap-3 text-xs text-emerald-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  {isUrdu
                    ? `تصدیق شدہ VIP ریفرل${withdrawalGate.unlockedByUserName ? ` (${withdrawalGate.unlockedByUserName})` : ''} کے ذریعے آپ کا 1 ودڈرا کھل چکا ہے۔ اس ودڈرا کی منظوری کے بعد اگلے ودڈرا کے لیے دوبارہ 1 نیا VIP 1 ریفرل ضروری ہوگا۔`
                    : `1 withdrawal unlocked via approved VIP referral${withdrawalGate.unlockedByUserName ? ` (${withdrawalGate.unlockedByUserName})` : ''}. After this withdrawal is approved, another new VIP 1 referral will be required for your next withdrawal.`}
                </p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="number"
                required
                min={config.minWithdrawal}
                max={Math.min(config.maxDailyWithdrawal, user.walletBalance || config.maxDailyWithdrawal)}
                step="1"
                disabled={hasPendingWithdrawal || isCooldownActive || referralBlocked}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder={
                  referralBlocked
                    ? 'Refer 1 new VIP 1 member to unlock...'
                    : isCooldownActive && unlockTimeMs
                      ? `Locked (${formatCountdownHms(unlockTimeMs, nowMs)} left)`
                      : hasPendingWithdrawal
                        ? 'Pending admin approval...'
                        : `Enter amount (${config.minWithdrawal} – ${remainingDailyWithdrawal})`
                }
                className="flex-1 rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={withdrawDisabled}
                className="h-12 px-7 rounded-xl bg-[#F5C451] hover:bg-[#D4AF37] disabled:opacity-40 disabled:cursor-not-allowed text-[#08120F] font-semibold text-sm tracking-wide whitespace-nowrap"
              >
                {referralBlocked
                  ? 'REFERRAL REQUIRED'
                  : isCooldownActive && unlockTimeMs
                    ? `LOCKED (${formatCountdownHms(unlockTimeMs, nowMs)})`
                    : hasPendingWithdrawal
                      ? 'PENDING APPROVAL'
                      : 'WITHDRAW NOW'}
              </button>
            </div>
            {!user.payoutDetails && (
              <p className="text-xs text-amber-300">
                {isUrdu ? 'پہلے پے آؤٹ اکاؤنٹ کی تفصیلات محفوظ کریں۔' : 'Save your payout details first to enable withdrawal requests.'}
              </p>
            )}
          </form>
        </div>
      )}

      {/* Deposit History */}
      <section className="glass-panel rounded-2xl p-5">
        <h3 className="font-display text-base font-semibold text-white mb-3">
          {isUrdu ? 'ڈپازٹ ہسٹری' : 'Deposit History'}
        </h3>
        {deposits.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            {isUrdu ? 'ابھی تک کوئی ڈپازٹ نہیں۔' : 'No deposits yet. Use the deposit form above to submit your first request.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-400 border-b border-[#1E362E]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Plan</th>
                  <th className="py-2.5 pr-4 font-medium">Method / TID</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                  <th className="py-2.5 font-medium text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E362E]/70">
                {deposits.map((d) => {
                  const sUrl = screenshotUrl(d.screenshotFile, token);
                  return (
                    <tr key={d.id}>
                      <td className="py-3 pr-4 text-slate-100 font-medium whitespace-nowrap">{d.planName}</td>
                      <td className="py-3 pr-4 font-mono-num text-slate-300 whitespace-nowrap">
                        {d.paymentMethod === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'} · {d.transactionId}
                      </td>
                      <td className="py-3 pr-4 font-mono-num text-right text-white whitespace-nowrap">
                        {formatPkr(d.amount)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">{renderDepositStatus(d.status)}</td>
                      <td className="py-3 pr-4 font-mono-num text-slate-400 whitespace-nowrap">
                        {formatDateTime(d.createdAt)}
                      </td>
                      <td className="py-3 text-right">
                        {sUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewUrl(sUrl)}
                            className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                          >
                            <ImageIcon className="w-3.5 h-3.5" /> View
                          </button>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Withdrawal History */}
      <section className="glass-panel rounded-2xl p-5">
        <h3 className="font-display text-base font-semibold text-white mb-3">
          {isUrdu ? 'ودڈرا ہسٹری' : 'Withdrawal History'}
        </h3>
        {withdrawals.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            {isUrdu ? 'ابھی تک کوئی ودڈرا درخواست نہیں۔' : 'No withdrawal requests submitted yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-400 border-b border-[#1E362E]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Account</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Reference</th>
                  <th className="py-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E362E]/70">
                {withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 pr-4 text-slate-200 whitespace-nowrap">
                      {w.paymentMethod === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'} ·{' '}
                      <span className="font-mono-num">{w.mobileAccountNumber}</span>
                    </td>
                    <td className="py-3 pr-4 font-mono-num text-right text-white whitespace-nowrap">
                      {formatPkr(w.amount)}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {w.status === 'pending' && <span className="text-emerald-400 font-medium">Pending</span>}
                      {w.status === 'approved' && <span className="text-[#F5C451] font-semibold">Paid</span>}
                      {w.status === 'rejected' && <span className="text-red-400 font-medium">Rejected (Refunded)</span>}
                    </td>
                    <td className="py-3 pr-4 font-mono-num text-slate-400 whitespace-nowrap">
                      {w.payoutReference ?? w.adminNote ?? '—'}
                    </td>
                    <td className="py-3 font-mono-num text-slate-400 whitespace-nowrap">{formatDateTime(w.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative max-w-lg w-full bg-[#0B1612] border border-[#1E362E] rounded-2xl p-4">
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              className="absolute right-3 top-3 w-8 h-8 rounded-lg bg-black/60 text-white flex items-center justify-center"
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
