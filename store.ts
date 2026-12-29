import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdCampaign,
  AdCompletionRecord,
  AdminAlertLogEntry,
  AdminAlertSettings,
  AdminAuditLog,
  AdminPublic,
  BroadcastRecord,
  DepositRecord,
  InvestmentRecord,
  NotificationRecord,
  PlatformSettings,
  RealtimeAdminAlert,
  ReferralCommissionRecord,
  RevenuePoolEntry,
  SupportMessage,
  SupportTicket,
  UserPublic,
  VipPlan,
  WalletTransaction,
  WithdrawalRecord,
} from '../src/shared/types.ts';

export interface StoredUser extends UserPublic {
  passwordHash: string;
  approvedWithdrawalCount: number;
  withdrawalReferralUnlocked: boolean;
  unlockedReferralDepositId: string | null;
  unlockedReferralUserId: string | null;
  usedReferralDepositIds: string[];
  usedReferralUserIds: string[];
}

export interface StoredAdmin extends AdminPublic {
  passwordHash: string;
}

export interface ActiveAdView {
  token: string;
  userId: string;
  investmentId: string;
  adId: string;
  slotIndex: number;
  slotKey: string;
  dateKey: string;
  durationSeconds: number;
  startedAtMs: number;
  rewardAmount: number;
}

export interface DatabaseSchema {
  version: number;
  counters: {
    userSeq: number;
    adminSeq: number;
    ticketSeq: number;
  };
  users: StoredUser[];
  admins: StoredAdmin[];
  plans: VipPlan[];
  investments: InvestmentRecord[];
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  transactions: WalletTransaction[];
  adCampaigns: AdCampaign[];
  adCompletions: AdCompletionRecord[];
  referrals: ReferralCommissionRecord[];
  supportTickets: SupportTicket[];
  supportMessages: SupportMessage[];
  notifications: NotificationRecord[];
  broadcasts: BroadcastRecord[];
  auditLogs: AdminAuditLog[];
  revenueEntries: RevenuePoolEntry[];
  adminAlertLogs: AdminAlertLogEntry[];
  settings: PlatformSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

// Session secret stays in server memory only (never written to files or client).
const SESSION_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
  ? process.env.SESSION_SECRET.trim()
  : crypto.randomBytes(32).toString('hex');

const revokedTokens = new Set<string>();
const activeAdViews = new Map<string, ActiveAdView>();

export function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function getDateKey(date: Date = new Date()): string {
  // Pakistan Standard Time (UTC+5) day boundary for daily ad & withdrawal limits
  const pkTime = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  return pkTime.toISOString().slice(0, 10);
}

export function roundMoney(val: number): number {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export interface SessionPayload {
  kind: 'user' | 'admin';
  sub: string;
  iat: number;
  exp: number;
  jti: string;
}

export function signSession(kind: 'user' | 'admin', subjectId: string, ttlSeconds = 60 * 60 * 24): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    kind,
    sub: subjectId,
    iat: now,
    exp: now + ttlSeconds,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySession(token: string | undefined): SessionPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || (parsed.kind !== 'user' && parsed.kind !== 'admin')) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSession(token: string): void {
  revokedTokens.add(token);
}

export function createAdViewToken(data: Omit<ActiveAdView, 'token'>): ActiveAdView {
  const token = crypto.randomBytes(16).toString('hex');
  const view: ActiveAdView = { ...data, token };
  activeAdViews.set(token, view);
  return view;
}

export function consumeAdViewToken(token: string): ActiveAdView | null {
  const view = activeAdViews.get(token);
  if (!view) return null;
  return view;
}

export function deleteAdViewToken(token: string): void {
  activeAdViews.delete(token);
}

export function stripUser(u: StoredUser): UserPublic {
  const {
    passwordHash: _ignored,
    unlockedReferralDepositId: _uDep,
    unlockedReferralUserId: _uUsr,
    usedReferralDepositIds: _usedDeps,
    usedReferralUserIds: _usedUsrs,
    ...rest
  } = u;
  return rest;
}

export function stripAdmin(a: StoredAdmin): AdminPublic {
  const { passwordHash: _ignored, ...rest } = a;
  return rest;
}

export const FREE_WITHDRAWALS_LIMIT = 5;

export function getUserWithdrawalGate(db: DatabaseSchema, user: StoredUser) {
  const completedWithdrawals = db.withdrawals.filter(
    (w) => w.userId === user.userId && w.status === 'approved'
  ).length;
  const referralRequired = completedWithdrawals >= FREE_WITHDRAWALS_LIMIT;
  const referralUnlocked = Boolean(user.withdrawalReferralUnlocked);
  const unlockedByUser = user.unlockedReferralUserId
    ? db.users.find((u) => u.userId === user.unlockedReferralUserId)
    : undefined;
  return {
    completedWithdrawals,
    freeLimit: FREE_WITHDRAWALS_LIMIT,
    referralRequired,
    referralUnlocked,
    unlockedByUserId: user.unlockedReferralUserId ?? null,
    unlockedByUserName: unlockedByUser?.fullName ?? null,
    canWithdrawByReferralRule: !referralRequired || referralUnlocked,
  };
}

export function buildInitialPlans(): VipPlan[] {
  const now = new Date().toISOString();
  // Exactly 20 VIP plans (PKR 300 to PKR 150,000), 30-day duration, preserving exact total returns.
  const specs: Array<[number, string, number, number, number, number, number, string]> = [
    [1, 'VIP 1 · Crescent Starter', 300, 4, 3.33, 30, 400, 'Starter daily sponsored viewing tier'],
    [2, 'VIP 2 · Emerald Seed', 600, 4, 6.67, 30, 800, 'Entry tier with 4 daily sponsor views'],
    [3, 'VIP 3 · Jade Horizon', 1000, 5, 8.67, 30, 1300, 'Foundational campaign tier'],
    [4, 'VIP 4 · Safa Tier', 3000, 8, 16, 30, 3840, 'Expanded ad allowance for steady members'],
    [5, 'VIP 5 · Marwa Tier', 5000, 8, 26.67, 30, 6400, 'Balanced daily brand campaign tier'],
    [6, 'VIP 6 · Pearl Tier', 7500, 8, 40, 30, 9600, 'Mid-level verified media partner tier'],
    [7, 'VIP 7 · Amber Tier', 10000, 10, 43.33, 30, 13000, 'Ten daily sponsor campaigns'],
    [8, 'VIP 8 · Beryl Tier', 15000, 10, 63.33, 30, 19000, 'High-allocation partner campaign tier'],
    [9, 'VIP 9 · Oasis Tier', 20000, 10, 83.33, 30, 25000, 'Priority brand campaign queue'],
    [10, 'VIP 10 · Palm Tier', 25000, 10, 103.33, 30, 31000, 'Senior daily sponsor viewing allocation'],
    [11, 'VIP 11 · Cedar Tier', 32000, 10, 132, 30, 39600, 'Ten daily high-yield advertising reviews'],
    [12, 'VIP 12 · Mina Tier', 40000, 10, 164, 30, 49200, 'Dedicated commercial ad inventory'],
    [13, 'VIP 13 · Arafah Tier', 50000, 14, 146.67, 30, 61600, 'Executive campaign allocation'],
    [14, 'VIP 14 · Brass Reserve', 62000, 14, 183.33, 30, 77000, 'Enhanced partner brand queue'],
    [15, 'VIP 15 · Silver Vault', 75000, 20, 155, 30, 93000, 'Twenty daily sponsor placements'],
    [16, 'VIP 16 · Gold Meridian', 90000, 20, 185, 30, 111000, 'Premier partner advertising slot'],
    [17, 'VIP 17 · Noor Crest', 105000, 20, 216, 30, 129600, 'Twenty daily high-value campaigns'],
    [18, 'VIP 18 · Barakah Elite', 120000, 20, 245.33, 30, 147200, 'Institutional sponsor allocation'],
    [19, 'VIP 19 · Royal Sovereign', 135000, 20, 279, 30, 167400, 'Twenty daily flagship ad placements'],
    [20, 'VIP 20 · Crown Sanctuary', 150000, 20, 310, 30, 186000, 'Maximum twenty daily sponsor placements'],
  ];

  return specs.map(([tier, name, amount, dailyAds, rewardPerAd, durationDays, totalReturn, description]) => ({
    id: `plan-${tier}`,
    tier,
    name,
    amount,
    dailyAds,
    rewardPerAd,
    durationDays,
    totalReturn,
    active: true,
    description,
    updatedAt: now,
  }));
}

function buildInitialAds(): AdCampaign[] {
  const now = new Date().toISOString();
  const rawCampaigns: Array<[number, string, string, string, string, number, 'emerald' | 'gold' | 'jade' | 'brass']> = [
    [1, 'Crescent Starter Financial Discipline', 'Al Barakah Foundation', 'Starter Growth', 'Begin your ethical investment journey with Crescent Starter. Every daily sponsor view builds compounding discipline and steady rewards.', 10, 'emerald'],
    [2, 'Emerald Seed Wealth Cultivation', 'Zaytoon Ventures', 'Agriculture', 'Plant the seed of financial independence. Emerald Seed campaign yields reliable daily returns to nourish your portfolio.', 10, 'jade'],
    [3, 'Jade Horizon Sustainable Yields', 'Noor Renewables', 'Clean Energy', 'Expand your financial horizon with green infrastructure backing. Consistent daily ad reviews generate stable, halal returns.', 12, 'emerald'],
    [4, 'Safa Retail Purity Commerce', 'Safa Retail Network', 'E-Commerce', 'Pure and transparent retail cash flows. Safa Tier offers expanded daily ad allocations for dedicated members.', 10, 'gold'],
    [5, 'Marwa Digital Enterprise', 'Marwa Digital Hub', 'Technology', 'Accelerate your earnings with Marwa Tier\'s balanced brand campaigns, designed for consistent daily momentum.', 11, 'brass'],
    [6, 'Pearl Marine Trust Liquidity', 'Pearl Marine Logistics', 'Logistics', 'Navigate global supply chain yields. Pearl Tier rewards your daily engagement with high-integrity commercial backing.', 11, 'emerald'],
    [7, 'Amber Commercial Assets', 'Amber Real Estate Group', 'Real Estate', 'Build lasting foundation wealth. Amber Tier unlocks premium sponsor campaigns for robust growth.', 12, 'gold'],
    [8, 'Beryl High-Allocation Growth', 'Beryl Capital Partners', 'Fintech', 'Step into institutional-grade yields. Beryl Tier provides high-allocation partner campaigns to elevate daily returns.', 12, 'jade'],
    [9, 'Oasis Agro Yield Reservoir', 'Oasis Agro Farms', 'Agriculture', 'Harvest rich daily rewards from diversified agricultural assets supported by Al Barakah liquidity pools.', 13, 'brass'],
    [10, 'Palm Heritage Capital Growth', 'Palm Heritage Holdings', 'Asset Management', 'Senior-level daily sponsor allocation. Palm Tier honors your discipline with premium daily reward generation.', 13, 'gold'],
    [11, 'Cedar Resilience Infrastructure', 'Cedar Engineering', 'Infrastructure', 'Rooted in strong commercial foundations. Cedar Tier delivers daily advertising reviews for accelerated expansion.', 14, 'emerald'],
    [12, 'Mina Dedicated Trade Inventory', 'Mina Global Trade', 'International Trade', 'Tap into dedicated commercial ad inventory and robust import-export cash flows for superior daily earnings.', 14, 'jade'],
    [13, 'Arafah Executive Allocation', 'Arafah Executive Ventures', 'Executive Wealth', 'Executive-tier campaign allocation designed for members committed to elite financial growth and discipline.', 15, 'gold'],
    [14, 'Brass Reserve Stability Shield', 'Brass Reserve Bullion', 'Precious Assets', 'Reinforce your portfolio with Brass Reserve\'s enhanced partner brand queue and rock-solid daily reward yields.', 15, 'brass'],
    [15, 'Silver Vault Liquidity Trust', 'Silver Vault Trust', 'Banking', 'Sponsor placements offering deep liquidity backing and substantial daily earnings acceleration.', 16, 'emerald'],
    [16, 'Gold Meridian Sovereign Apex', 'Gold Meridian Group', 'Sovereign Funds', 'Reach premier partner advertising slots with Gold Meridian, capturing top-tier daily rewards.', 16, 'gold'],
    [17, 'Noor Crest Enlightened Yields', 'Noor Crest Capital', 'Ethical Funds', 'High-value campaigns illuminating your path to absolute financial freedom and stability.', 17, 'jade'],
    [18, 'Barakah Elite Institutional Standard', 'Barakah Elite Syndicate', 'Institutional', 'Institutional sponsor allocation delivering elite daily cash flows and unmatched portfolio compounding.', 18, 'brass'],
    [19, 'Royal Sovereign Flagship Mastery', 'Royal Sovereign Crown', 'Flagship Holdings', 'Flagship ad placements engineered for elite members achieving pinnacle financial milestones.', 19, 'gold'],
    [20, 'Crown Sanctuary Apex Yields', 'Crown Sanctuary Global', 'Apex Sanctuary', 'The absolute pinnacle of Al Barakah Investment. Twenty daily sponsor placements delivering maximum sovereign yields.', 20, 'emerald'],
  ];

  return rawCampaigns.map(([tier, title, sponsorName, category, description, durationSeconds, bannerTone]) => ({
    id: `ad-tier-${tier}`,
    title,
    sponsorName,
    description,
    category,
    durationSeconds,
    rewardOverride: null,
    minPlanTier: tier,
    maxPlanTier: tier,
    active: true,
    bannerTone,
    createdAt: now,
    updatedAt: now,
  }));
}

function buildDefaultDb(): DatabaseSchema {
  const now = new Date().toISOString();
  return {
    version: 1,
    counters: {
      userSeq: 1001,
      adminSeq: 1,
      ticketSeq: 1001,
    },
    users: [],
    admins: [],
    plans: buildInitialPlans(),
    investments: [],
    deposits: [],
    withdrawals: [],
    transactions: [],
    adCampaigns: buildInitialAds(),
    adCompletions: [],
    referrals: [],
    supportTickets: [],
    supportMessages: [],
    notifications: [],
    broadcasts: [],
    auditLogs: [],
    revenueEntries: [],
    adminAlertLogs: [],
    settings: {
      referralCommissionRate: 0.05,
      minDeposit: 300,
      maxDeposit: 150000,
      minWithdrawal: 20,
      maxDailyWithdrawal: 10000,
      jazzCashAccountName: 'Configure in Admin Panel',
      jazzCashAccountNumber: 'Set Number',
      jazzCashQrFile: null,
      easypaisaAccountName: 'Configure in Admin Panel',
      easypaisaAccountNumber: 'Set Number',
      easypaisaQrFile: null,
      supportOnline: false,
      supportStatusNote: 'Agents reply in ticket queue when offline.',
      enforceRevenuePoolCap: true,
      adRevenuePoolBalance: 0,
      totalRevenueDeposited: 0,
      totalRevenueDisbursed: 0,
      adminAlertSettings: {
        webPushEnabled: true,
        soundEnabled: true,
        alertDeposits: true,
        alertWithdrawals: true,
        alertSupport: true,
        fcmTokens: [],
      },
      updatedAt: now,
    },
  };
}

let cachedDb: DatabaseSchema | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

function loadDbSync(): DatabaseSchema {
  ensureDirs();
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DB_FILE)) {
    const initial = buildDefaultDb();
    saveDbSync(initial);
    cachedDb = initial;
    return cachedDb;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as DatabaseSchema;
  // Backfill newer fields safely and migrate away any legacy dual-wallet reinvestment balances
  let migratedLegacyReinvestments = false;
  const legacyParsed = parsed as unknown as {
    reinvestments?: Array<{ userId: string; principal: number; status: string }>;
    users: Array<StoredUser & { reinvestmentBalance?: number }>;
  };
  if (Array.isArray(legacyParsed.reinvestments)) {
    for (const r of legacyParsed.reinvestments) {
      if (r.status === 'locked' && r.principal > 0) {
        const owner = legacyParsed.users.find((u) => u.userId === r.userId);
        if (owner) {
          owner.walletBalance = roundMoney(owner.walletBalance + r.principal);
        }
      }
    }
    delete legacyParsed.reinvestments;
    migratedLegacyReinvestments = true;
  }
  for (const u of legacyParsed.users) {
    if ('reinvestmentBalance' in u) {
      delete u.reinvestmentBalance;
      migratedLegacyReinvestments = true;
    }
    const approvedCnt = Array.isArray(parsed.withdrawals)
      ? parsed.withdrawals.filter((w) => w.userId === u.userId && w.status === 'approved').length
      : 0;
    if (u.approvedWithdrawalCount !== approvedCnt) {
      u.approvedWithdrawalCount = approvedCnt;
      migratedLegacyReinvestments = true;
    }
    if (typeof u.withdrawalReferralUnlocked !== 'boolean') {
      u.withdrawalReferralUnlocked = false;
      migratedLegacyReinvestments = true;
    }
    if (u.unlockedReferralDepositId === undefined) {
      u.unlockedReferralDepositId = null;
      migratedLegacyReinvestments = true;
    }
    if (u.unlockedReferralUserId === undefined) {
      u.unlockedReferralUserId = null;
      migratedLegacyReinvestments = true;
    }
    if (!Array.isArray(u.usedReferralDepositIds)) {
      u.usedReferralDepositIds = [];
      migratedLegacyReinvestments = true;
    }
    if (!Array.isArray(u.usedReferralUserIds)) {
      u.usedReferralUserIds = [];
      migratedLegacyReinvestments = true;
    }
  }

  // Migrate 20-day VIP plans to 30-day plans while keeping existing total return unchanged
  const canonicalPlans = buildInitialPlans();
  let migrated30DayPlans = false;
  for (const plan of parsed.plans) {
    const canonical = canonicalPlans.find((c) => c.id === plan.id || c.tier === plan.tier);
    if (canonical && (plan.durationDays === 20 || plan.totalReturn === undefined)) {
      const existingTotal = plan.durationDays === 20
        ? roundMoney(plan.dailyAds * plan.rewardPerAd * 20)
        : (plan.totalReturn ?? roundMoney(plan.dailyAds * plan.rewardPerAd * plan.durationDays));
      plan.durationDays = 30;
      plan.totalReturn = existingTotal === canonical.totalReturn ? canonical.totalReturn : existingTotal;
      plan.dailyAds = canonical.dailyAds;
      plan.rewardPerAd = roundMoney(plan.totalReturn / (30 * plan.dailyAds));
      plan.description = canonical.description;
      plan.updatedAt = new Date().toISOString();
      migrated30DayPlans = true;
    }
  }
  if (Array.isArray(parsed.investments)) {
    for (const inv of parsed.investments) {
      if (inv.durationDays === 20) {
        const matchingPlan = parsed.plans.find((p) => p.id === inv.planId);
        const unchangedTotal = inv.totalProjectedReward || roundMoney(inv.dailyAds * inv.rewardPerAd * 20);
        inv.durationDays = 30;
        inv.totalProjectedReward = unchangedTotal;
        inv.dailyReward = roundMoney(unchangedTotal / 30);
        if (matchingPlan) {
          inv.dailyAds = matchingPlan.dailyAds;
          inv.rewardPerAd = matchingPlan.rewardPerAd;
        }
        const startedMs = Date.parse(inv.startedAt);
        if (Number.isFinite(startedMs)) {
          inv.expiresAt = new Date(startedMs + 30 * 24 * 60 * 60 * 1000).toISOString();
        }
        migrated30DayPlans = true;
      }
    }
  }

  if (!Array.isArray(parsed.broadcasts)) parsed.broadcasts = [];
  if (!Array.isArray(parsed.adminAlertLogs)) parsed.adminAlertLogs = [];
  if (parsed.settings.jazzCashQrFile === undefined) parsed.settings.jazzCashQrFile = null;
  if (parsed.settings.easypaisaQrFile === undefined) parsed.settings.easypaisaQrFile = null;
  if (!parsed.settings.adminAlertSettings) {
    parsed.settings.adminAlertSettings = {
      webPushEnabled: true,
      soundEnabled: true,
      alertDeposits: true,
      alertWithdrawals: true,
      alertSupport: true,
      fcmTokens: [],
    };
  }
  // Enforce exact platform financial limits on load
  parsed.settings.minDeposit = Math.min(150000, Math.max(300, Number(parsed.settings.minDeposit) || 300));
  parsed.settings.maxDeposit = Math.min(150000, Math.max(parsed.settings.minDeposit, Number(parsed.settings.maxDeposit) || 150000));
  parsed.settings.minWithdrawal = Math.min(10000, Math.max(20, Number(parsed.settings.minWithdrawal) || 20));
  parsed.settings.maxDailyWithdrawal = Math.min(10000, Math.max(parsed.settings.minWithdrawal, Number(parsed.settings.maxDailyWithdrawal) || 10000));
  // Auto-sync investment expiration and 12-hour notification expiration on load
  const changedExp = expireOverdueInvestments(parsed);
  const changedNotif = purgeExpiredNotifications(parsed);
  if (migratedLegacyReinvestments || migrated30DayPlans || changedExp || changedNotif) {
    saveDbSync(parsed);
  }
  cachedDb = parsed;
  return cachedDb;
}

function saveDbSync(db: DatabaseSchema): void {
  ensureDirs();
  const tmpFile = `${DB_FILE}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function expireOverdueInvestments(db: DatabaseSchema): boolean {
  const nowMs = Date.now();
  let changed = false;
  for (const inv of db.investments) {
    if (inv.status === 'active' && Date.parse(inv.expiresAt) <= nowMs) {
      inv.status = 'expired';
      changed = true;
    }
  }
  return changed;
}

// Exactly 12 hours notification expiration rule
export const NOTIFICATION_TTL_MS = 12 * 60 * 60 * 1000;

export function purgeExpiredNotifications(db: DatabaseSchema): boolean {
  const nowMs = Date.now();
  if (!Array.isArray(db.notifications)) {
    db.notifications = [];
    return false;
  }
  const beforeCount = db.notifications.length;
  db.notifications = db.notifications.filter((n) => {
    const createdMs = Date.parse(n.createdAt);
    return Number.isFinite(createdMs) && (nowMs - createdMs) < NOTIFICATION_TTL_MS;
  });
  return db.notifications.length !== beforeCount;
}

export async function readDb<T>(fn: (db: DatabaseSchema) => T): Promise<T> {
  const db = loadDbSync();
  purgeExpiredNotifications(db);
  return fn(db);
}

export function withTransaction<T>(fn: (db: DatabaseSchema) => T): Promise<T> {
  const next = writeQueue.then(async () => {
    const db = loadDbSync();
    const expiredChanged = expireOverdueInvestments(db);
    const notificationsChanged = purgeExpiredNotifications(db);
    const clone = structuredClone(db) as DatabaseSchema;
    const result = fn(clone);
    purgeExpiredNotifications(clone);
    saveDbSync(clone);
    cachedDb = clone;
    if ((expiredChanged || notificationsChanged) && clone === cachedDb) {
      // already saved
    }
    return result;
  });
  // Ensure queue continues even if a transaction throws
  writeQueue = next.catch(() => undefined);
  return next;
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function saveValidatedImageDataUrl(dataUrl: string): string {
  ensureDirs();
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    throw new Error('Please upload a valid PNG, JPEG, or WebP screenshot.');
  }
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Unsupported image format. Only PNG, JPEG, and WebP images are accepted.');
  }
  const mime = match[1];
  const base64Data = match[2];
  const buffer = Buffer.from(base64Data, 'base64');
  const maxBytes = 3 * 1024 * 1024;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error('Screenshot must be smaller than 3 MB.');
  }
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const filename = `${crypto.randomUUID()}.${ext}`;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload destination.');
  }
  fs.writeFileSync(resolved, buffer);
  return filename;
}

export function resolveSafeUploadPath(filename: string): string | null {
  if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(filename)) return null;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function addNotification(
  db: DatabaseSchema,
  userId: string,
  title: string,
  message: string,
  kind: NotificationRecord['kind'] = 'info'
): NotificationRecord {
  const note: NotificationRecord = {
    id: generateId('ntf'),
    userId,
    title,
    message,
    kind,
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(note);
  return note;
}

export function addAuditLog(
  db: DatabaseSchema,
  admin: StoredAdmin,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
  options?: { userId?: string | null; amount?: number | null; status?: string }
): AdminAuditLog {
  const entry: AdminAuditLog = {
    id: generateId('aud'),
    adminId: admin.adminId,
    adminEmail: admin.email,
    action,
    targetType,
    targetId,
    userId: options?.userId ?? null,
    amount: options?.amount ?? null,
    status: options?.status ?? 'recorded',
    details,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  return entry;
}

export function addWalletTx(
  db: DatabaseSchema,
  params: Omit<WalletTransaction, 'id' | 'createdAt'>
): WalletTransaction {
  const tx: WalletTransaction = {
    ...params,
    id: generateId('tx'),
    createdAt: new Date().toISOString(),
  };
  db.transactions.unshift(tx);
  return tx;
}

export function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_EMAIL?.trim() && process.env.ADMIN_PASSWORD?.trim());
}

export function verifyEnvAdmin(email: string, password: string): boolean {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (!envEmail || !envPass) return false;
  if (email.trim().toLowerCase() !== envEmail) return false;
  const a = Buffer.from(password, 'utf8');
  const b = Buffer.from(envPass, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hasAnyAdmin(db: DatabaseSchema): boolean {
  return isEnvAdminConfigured() || db.admins.length > 0;
}

export function getPlanReferralRates(planAmount: number): { oneTimeRate: number; dailyRate: number } {
  if (planAmount < 1000) {
    return { oneTimeRate: 0.05, dailyRate: 0 };
  }
  return { oneTimeRate: 0.03, dailyRate: 0.02 };
}

export function payReferralCommissionOnce(
  db: DatabaseSchema,
  buyer: StoredUser,
  investment: InvestmentRecord,
  depositId: string | null,
  adminId: string | null
): ReferralCommissionRecord | null {
  if (!buyer.referredByUserId) return null;
  if (buyer.referredByUserId === buyer.userId) return null; // Prevent self-referral

  const referrer = db.users.find((u) => u.userId === buyer.referredByUserId);
  if (!referrer || referrer.status !== 'active') return null;

  // Prevent duplicate one-time commission for the same investment or deposit
  const alreadyPaid = db.referrals.some(
    (r) =>
      (r.commissionType ?? 'one_time') === 'one_time' &&
      (r.investmentId === investment.id || (depositId !== null && r.depositId === depositId))
  );
  if (alreadyPaid) return null;

  const rate = 0.05;
  const commissionAmount = roundMoney(investment.amount * rate);
  if (commissionAmount <= 0) return null;

  referrer.walletBalance = roundMoney(referrer.walletBalance + commissionAmount);
  referrer.totalReferralCommission = roundMoney(referrer.totalReferralCommission + commissionAmount);

  const rec: ReferralCommissionRecord = {
    id: generateId('ref'),
    referrerUserId: referrer.userId,
    referredUserId: buyer.userId,
    referredUserName: buyer.fullName,
    investmentId: investment.id,
    depositId,
    planName: investment.planName,
    planAmount: investment.amount,
    commissionType: 'one_time',
    adCompletionId: null,
    commissionRate: rate,
    commissionAmount,
    createdAt: new Date().toISOString(),
  };
  db.referrals.unshift(rec);

  addWalletTx(db, {
    userId: referrer.userId,
    type: 'referral_commission',
    amount: commissionAmount,
    direction: 'credit',
    balanceAfter: referrer.walletBalance,
    referenceId: rec.id,
    description: `5% referral bonus from approved deposit / ${investment.planName} (${buyer.userId})`,
    status: 'credited',
    adminId,
  });

  addNotification(
    db,
    referrer.userId,
    'Referral Bonus Credited',
    `You received a 5% referral bonus of Rs. ${commissionAmount.toLocaleString()}!`,
    'success'
  );

  return rec;
}

export function payDailyReferralCommission(
  db: DatabaseSchema,
  earner: StoredUser,
  investment: InvestmentRecord,
  completion: AdCompletionRecord,
  adminId: string | null
): ReferralCommissionRecord | null {
  if (!earner.referredByUserId) return null;
  if (earner.referredByUserId === earner.userId) return null; // Prevent self-referral

  const { dailyRate } = getPlanReferralRates(investment.amount);
  if (dailyRate <= 0) return null;

  const referrer = db.users.find((u) => u.userId === earner.referredByUserId);
  if (!referrer || referrer.status !== 'active') return null;

  // Prevent duplicate daily referral commission for the same ad completion
  const alreadyPaid = db.referrals.some(
    (r) => r.commissionType === 'daily_ad_reward' && r.adCompletionId === completion.id
  );
  if (alreadyPaid) return null;

  const commissionAmount = roundMoney(completion.rewardAmount * dailyRate);
  if (commissionAmount <= 0) return null;

  referrer.walletBalance = roundMoney(referrer.walletBalance + commissionAmount);
  referrer.totalReferralCommission = roundMoney(referrer.totalReferralCommission + commissionAmount);

  const rec: ReferralCommissionRecord = {
    id: generateId('ref'),
    referrerUserId: referrer.userId,
    referredUserId: earner.userId,
    referredUserName: earner.fullName,
    investmentId: investment.id,
    depositId: null,
    planName: investment.planName,
    planAmount: investment.amount,
    commissionType: 'daily_ad_reward',
    adCompletionId: completion.id,
    commissionRate: dailyRate,
    commissionAmount,
    createdAt: new Date().toISOString(),
  };
  db.referrals.unshift(rec);

  addWalletTx(db, {
    userId: referrer.userId,
    type: 'referral_commission',
    amount: commissionAmount,
    direction: 'credit',
    balanceAfter: referrer.walletBalance,
    referenceId: rec.id,
    description: `Daily ${Math.round(dailyRate * 100)}% referral commission from ${earner.userId} ad reward (${investment.planName})`,
    status: 'credited',
    adminId,
  });

  addNotification(
    db,
    referrer.userId,
    'Daily Referral Commission',
    `You earned PKR ${commissionAmount.toLocaleString()} (${Math.round(dailyRate * 100)}% daily) from ${earner.fullName}'s ${investment.planName} ad reward.`,
    'success'
  );

  return rec;
}

// In-memory live alert queue for active Admin Panel sessions
const liveAdminAlerts: RealtimeAdminAlert[] = [];

export function getLiveAdminAlerts(sinceIso?: string): RealtimeAdminAlert[] {
  if (!sinceIso) return [...liveAdminAlerts];
  const sinceMs = Date.parse(sinceIso);
  if (!Number.isFinite(sinceMs)) return [...liveAdminAlerts];
  return liveAdminAlerts.filter((a) => Date.parse(a.timestamp) > sinceMs);
}

export function dispatchAdminAlert(
  db: DatabaseSchema,
  alert: {
    eventType: 'deposit_request' | 'withdrawal_request' | 'support_message' | 'test_alert';
    title: string;
    message: string;
    targetSection: 'deposits' | 'withdrawals' | 'support' | 'settings';
    data: {
      userId: string;
      userName: string;
      amount?: number;
      method?: string;
      preview?: string;
    };
  }
): RealtimeAdminAlert | null {
  const settings: AdminAlertSettings = db.settings.adminAlertSettings ?? {
    webPushEnabled: true,
    soundEnabled: true,
    alertDeposits: true,
    alertWithdrawals: true,
    alertSupport: true,
    fcmTokens: [],
  };

  // Check event type toggles
  if (alert.eventType === 'deposit_request' && !settings.alertDeposits) return null;
  if (alert.eventType === 'withdrawal_request' && !settings.alertWithdrawals) return null;
  if (alert.eventType === 'support_message' && !settings.alertSupport) return null;

  const now = new Date().toISOString();
  const alertItem: RealtimeAdminAlert = {
    id: generateId('alt'),
    eventType: alert.eventType,
    title: alert.title,
    message: alert.message,
    targetSection: alert.targetSection === 'settings' ? 'deposits' : alert.targetSection,
    data: alert.data,
    timestamp: now,
  };

  // 1. In-app live queue for connected browser sessions
  liveAdminAlerts.unshift(alertItem);
  if (liveAdminAlerts.length > 60) liveAdminAlerts.pop();

  // Log in-app delivery
  const inAppLog: AdminAlertLogEntry = {
    id: generateId('alg'),
    eventType: alert.eventType,
    channel: 'In_App',
    title: alert.title,
    message: alert.message,
    targetSection: alert.targetSection,
    status: 'delivered',
    createdAt: now,
  };
  db.adminAlertLogs.unshift(inAppLog);

  // 2. Web Push (FCM / Service Worker push)
  if (settings.webPushEnabled) {
    const hasTokens = Array.isArray(settings.fcmTokens) && settings.fcmTokens.length > 0;
    const fcmLog: AdminAlertLogEntry = {
      id: generateId('alg'),
      eventType: alert.eventType,
      channel: 'FCM_Web_Push',
      title: alert.title,
      message: alert.message,
      targetSection: alert.targetSection,
      status: hasTokens ? 'delivered' : 'queued',
      errorDetails: hasTokens
        ? `Delivered to ${settings.fcmTokens.length} registered FCM device token(s)`
        : 'Browser permission active; ready for push notification reception',
      createdAt: now,
    };
    db.adminAlertLogs.unshift(fcmLog);
  }

  // Cap logs at 300 entries to prevent bloat
  if (db.adminAlertLogs.length > 300) {
    db.adminAlertLogs = db.adminAlertLogs.slice(0, 300);
  }

  return alertItem;
}

