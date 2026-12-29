import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ImagePlus,
  QrCode,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react';
import type { PaymentMethod, PublicConfig, VipPlan } from '../shared/types.ts';
import { apiRequest, formatPkr, readImageAsDataUrl } from '../lib/api.ts';
import { useLang } from '../lib/i18n.tsx';

interface DepositFlowProps {
  token: string;
  config: PublicConfig;
  plans: VipPlan[];
  walletBalance: number;
  initialPlanId?: string;
  onSubmitted: (notice: string) => void;
  onClose?: () => void;
  isModal?: boolean;
}

const DEPOSIT_TIMER_SECONDS = 15 * 60; // 15:00 minutes

export function DepositFlow({
  token,
  config,
  plans,
  walletBalance,
  initialPlanId,
  onSubmitted,
  onClose,
  isModal = false,
}: DepositFlowProps) {
  const { isUrdu } = useLang();
  const sortedPlans = useMemo(
    () => [...plans].filter((p) => p.active).sort((a, b) => a.tier - b.tier),
    [plans]
  );

  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    initialPlanId || sortedPlans[0]?.id || ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Easypaisa');
  const [transactionId, setTransactionId] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [timerLeft, setTimerLeft] = useState(DEPOSIT_TIMER_SECONDS);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialPlanId) setSelectedPlanId(initialPlanId);
  }, [initialPlanId]);

  useEffect(() => {
    setQrFailed(false);
  }, [paymentMethod, config.paymentAccounts]);

  useEffect(() => {
    if (timerLeft <= 0) return;
    const t = setInterval(() => setTimerLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [timerLeft > 0]);

  const selectedPlan = sortedPlans.find((p) => p.id === selectedPlanId) ?? sortedPlans[0] ?? null;
  const account = config.paymentAccounts[paymentMethod];

  const mins = String(Math.floor(timerLeft / 60)).padStart(2, '0');
  const secs = String(timerLeft % 60).padStart(2, '0');

  const copyAccountNumber = async () => {
    try {
      await navigator.clipboard.writeText(account.accountNumber);
      setCopiedAccount(true);
      setTimeout(() => setCopiedAccount(false), 1800);
    } catch {
      setCopiedAccount(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file);
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid screenshot image.');
    }
  };

  const handleWalletPurchase = async () => {
    if (!selectedPlan) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/user/investments/purchase', {
        method: 'POST',
        token,
        body: { planId: selectedPlan.id },
      });
      onSubmitted(`${selectedPlan.name} activated using your available wallet balance.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) {
      setError(isUrdu ? 'براہِ کرم VIP پلان منتخب کریں۔' : 'Please select a VIP plan.');
      return;
    }
    if (timerLeft <= 0) {
      setError(
        isUrdu
          ? 'ڈپازٹ ٹائمر ختم ہو چکا ہے۔ براہِ کرم ری سیٹ کریں اور تفصیلات دوبارہ چیک کریں۔'
          : 'Deposit timer expired. Please reset the timer and re-verify the account details.'
      );
      return;
    }
    if (!screenshotDataUrl) {
      setError(
        isUrdu
          ? 'براہِ کرم ادائیگی کا اسکرین شاٹ اپلوڈ کریں۔'
          : 'Please upload your payment screenshot before submitting.'
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/user/deposits', {
        method: 'POST',
        token,
        body: {
          planId: selectedPlan.id,
          paymentMethod,
          transactionId: transactionId.trim(),
          screenshotDataUrl,
        },
      });
      setTransactionId('');
      setScreenshotDataUrl(null);
      setScreenshotName(null);
      if (fileRef.current) fileRef.current.value = '';
      onSubmitted(
        isUrdu
          ? `${selectedPlan.name} (${formatPkr(selectedPlan.amount)}) کی ڈپازٹ درخواست موصول ہو گئی ہے اور Pending ہے۔`
          : `Deposit request for ${selectedPlan.name} (${formatPkr(selectedPlan.amount)}) submitted and marked Pending verification.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit deposit request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-[#F5C451] font-medium">
            {isUrdu ? 'تصدیق شدہ ڈپازٹ طریقہ کار' : 'Verified Deposit Flow'}
          </p>
          <h3 className={`font-display text-xl font-semibold text-white mt-0.5 ${isUrdu ? 'font-urdu' : ''}`}>
            {isUrdu ? 'ڈپازٹ جمع کروائیں' : 'Submit Deposit Request'}
          </h3>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close deposit dialog"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Prominent Bilingual Warning Banner */}
      <div className="rounded-2xl bg-amber-500/12 border border-[#F5C451]/45 p-4 space-y-2">
        <div className="flex items-start gap-2.5 text-xs text-[#FCE7A2] font-medium leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-[#F5C451] shrink-0 mt-0.5" />
          <p>
            Important: Send payment ONLY to the exact IBAN / Account Number and QR Code shown below.
            Payments sent to any wrong number or QR code will NOT be approved.
          </p>
        </div>
        <p dir="rtl" className="font-urdu text-sm text-[#F5C451] text-right leading-loose border-t border-[#F5C451]/20 pt-2">
          اہم ہدایت: ادائیگی صرف نیچے دیے گئے درست IBAN / اکاؤنٹ نمبر اور QR کوڈ پر بھیجیں۔ غلط نمبر یا QR کوڈ پر بھیجی گئی رقم منظور نہیں کی جائے گی۔
        </p>
      </div>

      {/* Clear Deposit Timer Bar */}
      <div className="rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Clock className={`w-4 h-4 shrink-0 ${timerLeft <= 120 ? 'text-red-400' : 'text-emerald-400'}`} />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">
              {isUrdu ? 'ڈپازٹ سیشن ٹائمر' : 'Deposit Session Timer'} ·{' '}
              <span dir="rtl" className="font-urdu text-slate-300">
                {isUrdu ? 'باقی وقت' : 'باقی وقت'}
              </span>
            </div>
            <div className={`font-mono-num text-lg font-semibold ${timerLeft <= 120 ? 'text-red-400' : 'text-[#F5C451]'}`}>
              {mins}:{secs}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setTimerLeft(DEPOSIT_TIMER_SECONDS)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#142620] hover:bg-[#1E362E] text-xs font-medium text-emerald-300 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {isUrdu ? 'ری سیٹ' : 'Reset'}
        </button>
      </div>

      {/* Plan Selector Dropdown + Auto-Filled Deposit Amount */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="block sm:col-span-2">
          <span className="block text-xs font-medium text-slate-300 mb-1.5">
            {isUrdu ? 'VIP پلان منتخب کریں (تمام 20 پلانز)' : 'Select VIP Plan (All 20 Plans)'}
          </span>
          <select
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-3.5 py-3 text-sm text-white focus:outline-none focus:border-[#10B981]"
          >
            {sortedPlans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {formatPkr(p.amount)} ({p.dailyAds} ads/day · {p.durationDays}d)
              </option>
            ))}
          </select>
        </label>

        <div>
          <span className="block text-xs font-medium text-slate-300 mb-1.5">
            {isUrdu ? 'خودکار رقم (PKR)' : 'Auto-Filled Amount'}
          </span>
          <div className="h-[46px] rounded-xl bg-[#11221C] border border-[#F5C451]/40 px-4 flex items-center justify-between font-mono-num text-base font-semibold text-[#F5C451]">
            <span>{selectedPlan ? formatPkr(selectedPlan.amount) : '—'}</span>
          </div>
        </div>
      </div>

      {/* Optional instant activation from wallet */}
      {selectedPlan && walletBalance >= selectedPlan.amount && (
        <div className="rounded-xl bg-[#13261F] border border-[#F5C451]/40 p-3.5 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-[#F5C451] flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5" />
              {isUrdu ? 'والٹ بیلنس دستیاب ہے' : 'Sufficient Wallet Balance'}
            </div>
            <div className="text-xs text-slate-300 mt-0.5 font-mono-num">
              {formatPkr(walletBalance)}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleWalletPurchase}
            className="px-4 py-2 rounded-lg bg-[#F5C451] hover:bg-[#D4AF37] text-[#08120F] text-xs font-semibold whitespace-nowrap"
          >
            {isUrdu ? 'والٹ سے فعال کریں' : 'Activate from Wallet'}
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Payment Method Selection: STRICTLY EasyPaisa & JazzCash */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-2">
            {isUrdu ? 'ادائیگی کا طریقہ منتخب کریں (صرف EasyPaisa یا JazzCash)' : 'Payment Method (EasyPaisa & JazzCash Only)'}
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {(['Easypaisa', 'JazzCash'] as PaymentMethod[]).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => {
                  setPaymentMethod(method);
                  setCopiedAccount(false);
                }}
                className={`h-11 rounded-xl text-sm font-semibold border transition-colors ${
                  paymentMethod === method
                    ? 'bg-[#10B981]/20 border-[#10B981] text-[#F5C451]'
                    : 'bg-[#08120F] border-[#1E362E] text-slate-300 hover:text-white'
                }`}
              >
                {method === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'}
              </button>
            ))}
          </div>
        </div>

        {/* Admin-Configured Account Holder Name, IBAN / Account Number & QR Code */}
        <div className="rounded-2xl bg-[#08120F] border border-[#1E362E] p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-3">
              <div>
                <div className="text-[11px] text-slate-400">
                  {isUrdu ? 'اکاؤنٹ ہولڈر کا نام / Account Holder Name' : 'Account Holder Name'}
                </div>
                <div className="text-sm font-semibold text-white mt-0.5">{account.accountName}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  {isUrdu ? 'IBAN / اکاؤنٹ نمبر' : 'IBAN / Account Number'}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span dir="ltr" className="font-mono-num text-sm sm:text-base text-emerald-400 font-semibold break-all">
                    {account.accountNumber}
                  </span>
                  <button
                    type="button"
                    onClick={copyAccountNumber}
                    className="p-1.5 rounded-lg bg-[#142620] text-slate-300 hover:text-white shrink-0"
                    aria-label="Copy IBAN or account number"
                  >
                    {copiedAccount ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="text-xs text-[#F5C451] font-medium">
                {isUrdu
                  ? `صرف ${selectedPlan ? formatPkr(selectedPlan.amount) : '—'} ${paymentMethod === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'} کے ذریعے بھیجیں۔`
                  : `Transfer exactly ${selectedPlan ? formatPkr(selectedPlan.amount) : '—'} via ${paymentMethod === 'Easypaisa' ? 'EasyPaisa' : 'JazzCash'}.`}
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl bg-[#0D1A15] border border-[#1E362E] p-3">
              {account.qrUrl && !qrFailed ? (
                <img
                  src={account.qrUrl}
                  alt={`${paymentMethod} QR Code`}
                  referrerPolicy="no-referrer"
                  onError={() => setQrFailed(true)}
                  className="w-40 h-40 object-contain rounded-lg bg-white p-1.5"
                />
              ) : (
                <div className="w-40 h-40 rounded-lg border border-dashed border-[#2C5044] flex flex-col items-center justify-center text-center p-3 text-slate-400 gap-2">
                  <QrCode className="w-8 h-8 text-[#F5C451]/70" />
                  <span className="text-[11px] leading-snug">
                    {isUrdu
                      ? 'ایڈمن کی طرف سے QR کوڈ ابھی اپلوڈ نہیں ہوا'
                      : 'QR code not uploaded by Admin yet'}
                  </span>
                </div>
              )}
              <span className="text-[10px] text-slate-400 mt-2">
                {paymentMethod === 'Easypaisa' ? 'EasyPaisa QR' : 'JazzCash QR'}
              </span>
            </div>
          </div>
        </div>

        {/* Simplified Submission: Only TID + Screenshot */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            {isUrdu ? 'ٹرانزیکشن آئی ڈی (TID)' : 'Transaction ID (TID)'}
          </label>
          <input
            type="text"
            required
            value={transactionId}
            onChange={(e) => setTransactionId(e.target.value)}
            placeholder={isUrdu ? 'درست TID درج کریں' : 'Enter exact EasyPaisa / JazzCash Transaction ID'}
            className="w-full rounded-xl bg-[#08120F] border border-[#1E362E] px-4 py-3 text-sm font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-[#10B981]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            {isUrdu ? 'ادائیگی کا اسکرین شاٹ اپلوڈ کریں (زیادہ سے زیادہ 3 MB)' : 'Payment Screenshot (PNG / JPG / WebP, max 3 MB)'}
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-xl border border-dashed border-[#2B4D40] hover:border-[#10B981] bg-[#08120F] px-4 py-4 text-xs text-slate-300 flex items-center justify-center gap-2 transition-colors"
          >
            <ImagePlus className="w-4 h-4 text-[#F5C451]" />
            {screenshotName
              ? `${isUrdu ? 'منسلک' : 'Attached'}: ${screenshotName}`
              : isUrdu
                ? 'اسکرین شاٹ منتخب کرنے کے لیے ٹیپ کریں'
                : 'Tap to upload payment screenshot'}
          </button>
          {screenshotDataUrl && (
            <img
              src={screenshotDataUrl}
              alt="Payment screenshot preview"
              className="mt-2 max-h-40 rounded-lg border border-[#1E362E] object-contain"
            />
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !selectedPlan}
          className="w-full h-12 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#04120D] font-semibold text-sm transition-colors"
        >
          {busy
            ? isUrdu
              ? 'جمع ہو رہا ہے...'
              : 'Submitting...'
            : isUrdu
              ? 'Pending ڈپازٹ درخواست جمع کریں'
              : 'Submit Deposit Request (Pending)'}
        </button>
      </form>
    </div>
  );
}
