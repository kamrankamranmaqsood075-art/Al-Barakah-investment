import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import type {
  AdminOverviewPayload,
  AdminUserProfilePayload,
  DateFilterRange,
  InvestmentRecord,
  PaymentMethod,
  PublicConfig,
  SupportMessage,
  SupportTicket,
  TicketStatus,
  UserDashboardPayload,
} from '../src/shared/types.ts';
import {
  addAuditLog,
  addNotification,
  addWalletTx,
  consumeAdViewToken,
  createAdViewToken,
  deleteAdViewToken,
  dispatchAdminAlert,
  FREE_WITHDRAWALS_LIMIT,
  generateId,
  getDateKey,
  getLiveAdminAlerts,
  getUserWithdrawalGate,
  hasAnyAdmin,
  hashPassword,
  isEnvAdminConfigured,
  NOTIFICATION_TTL_MS,
  payDailyReferralCommission,
  payReferralCommissionOnce,
  purgeExpiredNotifications,
  readDb,
  resolveSafeUploadPath,
  revokeSession,
  roundMoney,
  saveValidatedImageDataUrl,
  signSession,
  stripAdmin,
  stripUser,
  verifyEnvAdmin,
  verifyPassword,
  verifySession,
  withTransaction,
  type DatabaseSchema,
  type StoredAdmin,
  type StoredUser,
} from './store.ts';

interface AuthedRequest extends Request {
  authToken?: string;
  authUserId?: string;
  authAdminId?: string;
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim() || undefined;
}

function normalizeMobile(raw: string): string {
  return raw.replace(/[^\d+]/g, '').trim();
}

function getRangeBounds(range: string | undefined, from?: string, to?: string): { startMs: number; endMs: number } {
  const now = new Date();
  const pkNow = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const todayStartPk = Date.UTC(pkNow.getUTCFullYear(), pkNow.getUTCMonth(), pkNow.getUTCDate()) - 5 * 60 * 60 * 1000;
  const dayMs = 24 * 60 * 60 * 1000;

  switch (range as DateFilterRange) {
    case 'today':
      return { startMs: todayStartPk, endMs: todayStartPk + dayMs };
    case 'yesterday':
      return { startMs: todayStartPk - dayMs, endMs: todayStartPk };
    case '7d':
      return { startMs: todayStartPk - 6 * dayMs, endMs: todayStartPk + dayMs };
    case '30d':
      return { startMs: todayStartPk - 29 * dayMs, endMs: todayStartPk + dayMs };
    case 'custom': {
      const start = from ? Date.parse(`${from}T00:00:00+05:00`) : 0;
      const end = to ? Date.parse(`${to}T23:59:59.999+05:00`) : Date.now() + dayMs;
      return {
        startMs: Number.isFinite(start) ? start : 0,
        endMs: Number.isFinite(end) ? end : Date.now() + dayMs,
      };
    }
    default:
      return { startMs: 0, endMs: Number.MAX_SAFE_INTEGER };
  }
}

function inRange(iso: string, bounds: { startMs: number; endMs: number }): boolean {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms >= bounds.startMs && ms < bounds.endMs;
}

function findUser(db: DatabaseSchema, userId: string): StoredUser | undefined {
  return db.users.find((u) => u.userId === userId);
}

function findAdmin(db: DatabaseSchema, adminId: string): StoredAdmin | undefined {
  return db.admins.find((a) => a.adminId === adminId);
}

async function requireUser(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  const payload = verifySession(token);
  if (!payload || payload.kind !== 'user') {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  const user = await readDb((db) => findUser(db, payload.sub));
  if (!user) {
    res.status(401).json({ error: 'Account session expired.' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: 'Your account is currently suspended. Contact customer support.' });
    return;
  }
  req.authToken = token;
  req.authUserId = user.userId;
  next();
}

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  const payload = verifySession(token);
  if (!payload || payload.kind !== 'admin') {
    res.status(401).json({ error: 'Administrator authentication required.' });
    return;
  }
  const admin = await readDb((db) => findAdmin(db, payload.sub));
  if (!admin) {
    res.status(401).json({ error: 'Administrator session expired.' });
    return;
  }
  req.authToken = token;
  req.authAdminId = admin.adminId;
  next();
}

function buildPublicConfig(db: DatabaseSchema): PublicConfig {
  return {
    platformName: 'Al Barakah Baraka Investment',
    referralCommissionRate: db.settings.referralCommissionRate,
    minDeposit: db.settings.minDeposit,
    maxDeposit: db.settings.maxDeposit,
    minWithdrawal: db.settings.minWithdrawal,
    maxDailyWithdrawal: db.settings.maxDailyWithdrawal,
    paymentAccounts: {
      JazzCash: {
        accountName: db.settings.jazzCashAccountName,
        accountNumber: db.settings.jazzCashAccountNumber,
        qrUrl: db.settings.jazzCashQrFile
          ? `/api/config/qr/jazzcash?v=${encodeURIComponent(db.settings.jazzCashQrFile)}`
          : null,
      },
      Easypaisa: {
        accountName: db.settings.easypaisaAccountName,
        accountNumber: db.settings.easypaisaAccountNumber,
        qrUrl: db.settings.easypaisaQrFile
          ? `/api/config/qr/easypaisa?v=${encodeURIComponent(db.settings.easypaisaQrFile)}`
          : null,
      },
    },
    supportOnline: db.settings.supportOnline,
    supportStatusNote: db.settings.supportStatusNote,
    enforceRevenuePoolCap: db.settings.enforceRevenuePoolCap,
    adRevenuePoolBalance: db.settings.adRevenuePoolBalance,
    adminBootstrapRequired: !hasAnyAdmin(db),
  };
}

function buildUserDashboard(db: DatabaseSchema, user: StoredUser): UserDashboardPayload {
  const todayKey = getDateKey();
  const userInvestments = db.investments
    .filter((i) => i.userId === user.userId)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const activeInvestments = userInvestments.filter((i) => i.status === 'active');

  const dailyLimit = activeInvestments.reduce((sum, inv) => sum + inv.dailyAds, 0);
  const todaysCompletions = db.adCompletions.filter(
    (c) => c.userId === user.userId && c.dateKey === todayKey
  );
  const completedToday = todaysCompletions.length;
  const earnedToday = roundMoney(
    todaysCompletions
      .filter((c) => c.payoutStatus === 'credited')
      .reduce((sum, c) => sum + c.rewardAmount, 0)
  );
  const pendingPoolToday = roundMoney(
    todaysCompletions
      .filter((c) => c.payoutStatus === 'pending_revenue_pool')
      .reduce((sum, c) => sum + c.rewardAmount, 0)
  );

  const deposits = db.deposits
    .filter((d) => d.userId === user.userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const withdrawals = db.withdrawals
    .filter((w) => w.userId === user.userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const referrals = db.referrals
    .filter((r) => r.referrerUserId === user.userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const referralCount = db.users.filter((u) => u.referredByUserId === user.userId).length;
  const referredUsers = db.users
    .filter((u) => u.referredByUserId === user.userId)
    .map((u) => ({
      userId: u.userId,
      fullName: u.fullName,
      mobileNumber: u.mobileNumber,
      createdAt: u.createdAt,
      totalInvestment: u.totalInvestment,
    }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const transactions = db.transactions
    .filter((t) => t.userId === user.userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 200);

  purgeExpiredNotifications(db);
  const nowMs = Date.now();
  const notifications = db.notifications
    .filter(
      (n) =>
        n.userId === user.userId &&
        Number.isFinite(Date.parse(n.createdAt)) &&
        nowMs - Date.parse(n.createdAt) < NOTIFICATION_TTL_MS
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 100);

  const pendingW = withdrawals.find((w) => w.status === 'pending') ?? null;
  const lastApprovedW =
    withdrawals
      .filter((w) => w.status === 'approved')
      .sort(
        (a, b) =>
          Date.parse(b.reviewedAt ?? b.createdAt) - Date.parse(a.reviewedAt ?? a.createdAt)
      )[0] ?? null;
  const lastApprovedAt = lastApprovedW ? (lastApprovedW.reviewedAt ?? lastApprovedW.createdAt) : null;
  const approvedAtMs = lastApprovedAt ? Date.parse(lastApprovedAt) : NaN;
  const rawUnlockTimeMs = Number.isFinite(approvedAtMs)
    ? approvedAtMs + 24 * 60 * 60 * 1000
    : null;
  const activeUnlockTimeMs =
    rawUnlockTimeMs && rawUnlockTimeMs > nowMs ? rawUnlockTimeMs : null;

  const withdrawnToday = roundMoney(
    withdrawals
      .filter((w) => w.status !== 'rejected' && getDateKey(new Date(w.createdAt)) === todayKey)
      .reduce((sum, w) => sum + w.amount, 0)
  );

  return {
    user: stripUser(user),
    activeInvestments,
    investmentHistory: userInvestments,
    dailyAdStats: {
      dateKey: todayKey,
      dailyLimit,
      completedToday,
      remainingToday: Math.max(0, dailyLimit - completedToday),
      earnedToday,
      pendingPoolToday,
    },
    deposits,
    withdrawals,
    referrals,
    referredUsers,
    referralCount,
    transactions,
    notifications,
    unreadNotifications: notifications.filter((n) => !n.read).length,
    withdrawnToday,
    remainingDailyWithdrawal: Math.max(0, roundMoney(db.settings.maxDailyWithdrawal - withdrawnToday)),
    withdrawalCooldown: {
      hasPending: Boolean(pendingW),
      pendingAmount: pendingW ? pendingW.amount : 0,
      lastApprovedAt,
      nextAvailableAt: activeUnlockTimeMs ? new Date(activeUnlockTimeMs).toISOString() : null,
      unlockTimeMs: activeUnlockTimeMs,
    },
    withdrawalGate: getUserWithdrawalGate(db, user),
  };
}

function createInvestmentForPlan(
  db: DatabaseSchema,
  user: StoredUser,
  planId: string,
  sourceDepositId: string | null
): InvestmentRecord {
  const plan = db.plans.find((p) => p.id === planId);
  if (!plan) {
    throw new Error('Selected VIP plan was not found.');
  }
  const now = new Date();
  const expiresAt = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
  const totalProjectedReward = roundMoney(
    plan.totalReturn ?? plan.dailyAds * plan.rewardPerAd * plan.durationDays
  );
  const dailyReward = roundMoney(totalProjectedReward / plan.durationDays);
  const inv: InvestmentRecord = {
    id: generateId('inv'),
    userId: user.userId,
    planId: plan.id,
    planTier: plan.tier,
    planName: plan.name,
    amount: plan.amount,
    dailyAds: plan.dailyAds,
    rewardPerAd: plan.rewardPerAd,
    dailyReward,
    durationDays: plan.durationDays,
    totalProjectedReward,
    totalEarned: 0,
    sourceDepositId,
    status: 'active',
    startedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
  db.investments.unshift(inv);
  user.totalInvestment = roundMoney(user.totalInvestment + plan.amount);
  return inv;
}

function computeNextAdRewardForInvestment(
  db: DatabaseSchema,
  inv: InvestmentRecord,
  rewardOverride: number | null
): number {
  if (rewardOverride !== null) return roundMoney(rewardOverride);
  const totalPlanAds = Math.max(1, inv.dailyAds * inv.durationDays);
  const doneCount = db.adCompletions.filter((c) => c.investmentId === inv.id).length;
  const nextCount = Math.min(totalPlanAds, doneCount + 1);
  const targetCumulative = roundMoney((inv.totalProjectedReward * nextCount) / totalPlanAds);
  const remainingCap = Math.max(0, roundMoney(inv.totalProjectedReward - inv.totalEarned));
  const delta = roundMoney(targetCumulative - inv.totalEarned);
  if (delta > 0) return Math.min(delta, remainingCap);
  return Math.min(roundMoney(inv.rewardPerAd), remainingCap);
}

export function createApiRouter(): Router {
  const router = Router();

  // Public platform configuration
  router.get('/config/public', async (_req, res) => {
    try {
      const cfg = await readDb((db) => buildPublicConfig(db));
      res.json(cfg);
    } catch {
      res.status(500).json({ error: 'Unable to load platform settings.' });
    }
  });

  // Public serving of admin-configured payment QR code images (EasyPaisa / JazzCash only)
  router.get('/config/qr/:method', async (req, res) => {
    try {
      const method = String(req.params.method || '').toLowerCase();
      if (method !== 'jazzcash' && method !== 'easypaisa') {
        res.status(404).json({ error: 'Payment method not found.' });
        return;
      }
      const filename = await readDb((db) =>
        method === 'jazzcash' ? db.settings.jazzCashQrFile : db.settings.easypaisaQrFile
      );
      if (!filename) {
        res.status(404).json({ error: 'QR code not configured yet.' });
        return;
      }
      const filePath = resolveSafeUploadPath(filename);
      if (!filePath) {
        res.status(404).json({ error: 'QR code image unavailable.' });
        return;
      }
      res.sendFile(filePath);
    } catch {
      res.status(500).json({ error: 'Unable to load QR code.' });
    }
  });

  // Public VIP Plans list (exactly 20)
  router.get('/plans', async (_req, res) => {
    try {
      const data = await readDb((db) => ({
        plans: [...db.plans].sort((a, b) => a.tier - b.tier),
        referralCommissionRate: db.settings.referralCommissionRate,
      }));
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Unable to load VIP plans.' });
    }
  });

  // Secure authenticated image serving (owner or admin only)
  router.get('/uploads/:filename', async (req: AuthedRequest, res) => {
    try {
      const filename = String(req.params.filename || '');
      const token = extractBearer(req) || (typeof req.query.token === 'string' ? req.query.token : undefined);
      const session = verifySession(token);
      if (!session) {
        res.status(401).json({ error: 'Unauthorized screenshot access.' });
        return;
      }

      const filePath = resolveSafeUploadPath(filename);
      if (!filePath) {
        res.status(404).json({ error: 'Screenshot not found.' });
        return;
      }

      const allowed = await readDb((db) => {
        if (session.kind === 'admin' && findAdmin(db, session.sub)) return true;
        if (session.kind === 'user') {
          const isDepositOwner = db.deposits.some((d) => d.screenshotFile === filename && d.userId === session.sub);
          if (isDepositOwner) return true;
          const msg = db.supportMessages.find((m) => m.screenshotFile === filename);
          if (msg) {
            const ticket = db.supportTickets.find((t) => t.id === msg.ticketId);
            return ticket?.userId === session.sub;
          }
        }
        return false;
      });

      if (!allowed) {
        res.status(403).json({ error: 'You do not have permission to view this screenshot.' });
        return;
      }

      res.sendFile(filePath);
    } catch {
      res.status(500).json({ error: 'Unable to load screenshot.' });
    }
  });

  // ==================== USER AUTH ====================
  router.post('/auth/register', async (req, res) => {
    try {
      const fullName = String(req.body?.fullName ?? '').trim();
      const mobileNumber = normalizeMobile(String(req.body?.mobileNumber ?? ''));
      const password = String(req.body?.password ?? '');
      const confirmPassword = String(req.body?.confirmPassword ?? '');
      const referralCodeInput = String(req.body?.referralCode ?? '').trim().toUpperCase();

      if (fullName.length < 2 || fullName.length > 80) {
        res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
        return;
      }
      if (!/^\+?\d{10,15}$/.test(mobileNumber)) {
        res.status(400).json({ error: 'Enter a valid mobile number (10–15 digits).' });
        return;
      }
      if (password.length < 6 || password.length > 100) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'Password and confirm password do not match.' });
        return;
      }

      const result = await withTransaction((db) => {
        const duplicate = db.users.some((u) => u.mobileNumber === mobileNumber);
        if (duplicate) {
          throw new Error('This mobile number is already registered.');
        }

        let referredByUserId: string | null = null;
        if (referralCodeInput) {
          const referrer = db.users.find(
            (u) => u.referralCode.toUpperCase() === referralCodeInput || u.userId.toUpperCase() === referralCodeInput
          );
          if (!referrer) {
            throw new Error('Referral code not found. Leave blank or verify the code.');
          }
          referredByUserId = referrer.userId;
        }

        const seq = db.counters.userSeq++;
        const userId = `AB-${seq}`;
        const referralCode = `BRK${seq}`;
        const user: StoredUser = {
          id: generateId('usr'),
          userId,
          fullName,
          mobileNumber,
          referralCode,
          referredByUserId,
          walletBalance: 0,
          reservedBalance: 0,
          totalInvestment: 0,
          totalAdRewards: 0,
          totalReferralCommission: 0,
          totalWithdrawn: 0,
          approvedWithdrawalCount: 0,
          withdrawalReferralUnlocked: false,
          unlockedReferralDepositId: null,
          unlockedReferralUserId: null,
          usedReferralDepositIds: [],
          usedReferralUserIds: [],
          payoutDetails: null,
          status: 'active',
          createdAt: new Date().toISOString(),
          passwordHash: hashPassword(password),
        };
        db.users.unshift(user);

        addNotification(
          db,
          userId,
          'Welcome to Al Barakah Baraka Investment',
          `Your unique User ID is ${userId}. Explore the 20 VIP plans and complete daily sponsor views once activated.`,
          'success'
        );

        return stripUser(user);
      });

      const token = signSession('user', result.userId);
      res.status(201).json({ token, user: result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const mobileNumber = normalizeMobile(String(req.body?.mobileNumber ?? ''));
      const password = String(req.body?.password ?? '');
      if (!mobileNumber || !password) {
        res.status(400).json({ error: 'Enter your mobile number and password.' });
        return;
      }

      const user = await readDb((db) => db.users.find((u) => u.mobileNumber === mobileNumber));
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid mobile number or password.' });
        return;
      }
      if (user.status !== 'active') {
        res.status(403).json({ error: 'Account suspended. Contact customer support.' });
        return;
      }

      const token = signSession('user', user.userId);
      res.json({ token, user: stripUser(user) });
    } catch {
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  router.post('/auth/logout', (req: AuthedRequest, res) => {
    const token = extractBearer(req);
    if (token) revokeSession(token);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireUser, async (req: AuthedRequest, res) => {
    const user = await readDb((db) => {
      const found = findUser(db, req.authUserId!);
      return found ? stripUser(found) : null;
    });
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user });
  });

  // ==================== ADMIN AUTH & BOOTSTRAP ====================
  router.get('/admin/bootstrap-status', async (_req, res) => {
    const required = await readDb((db) => !hasAnyAdmin(db));
    res.json({ bootstrapRequired: required, envConfigured: isEnvAdminConfigured() });
  });

  router.post('/admin/bootstrap', async (req, res) => {
    try {
      const fullName = String(req.body?.fullName ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const confirmPassword = String(req.body?.confirmPassword ?? '');

      if (fullName.length < 2 || fullName.length > 80) {
        res.status(400).json({ error: 'Enter administrator full name.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'Passwords do not match.' });
        return;
      }

      const admin = await withTransaction((db) => {
        if (hasAnyAdmin(db)) {
          throw new Error('Administrator account is already configured.');
        }
        const seq = db.counters.adminSeq++;
        const record: StoredAdmin = {
          id: generateId('adm'),
          adminId: `ADM-${String(seq).padStart(3, '0')}`,
          fullName,
          email,
          role: 'super_admin',
          createdAt: new Date().toISOString(),
          passwordHash: hashPassword(password),
        };
        db.admins.push(record);
        addAuditLog(db, record, 'ADMIN_BOOTSTRAP', 'admin', record.adminId, 'Initial administrator account claimed.');
        return stripAdmin(record);
      });

      const token = signSession('admin', admin.adminId);
      res.status(201).json({ token, admin });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to complete admin setup.' });
    }
  });

  router.post('/admin/login', async (req, res) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      if (!email || !password) {
        res.status(400).json({ error: 'Enter administrator email and password.' });
        return;
      }

      let adminPublic = null;

      // Env override takes precedence when configured
      if (isEnvAdminConfigured() && verifyEnvAdmin(email, password)) {
        adminPublic = await withTransaction((db) => {
          let existing = db.admins.find((a) => a.email === email);
          if (!existing) {
            const seq = db.counters.adminSeq++;
            existing = {
              id: generateId('adm'),
              adminId: `ADM-${String(seq).padStart(3, '0')}`,
              fullName: 'Platform Administrator',
              email,
              role: 'super_admin',
              createdAt: new Date().toISOString(),
              passwordHash: hashPassword(password),
            };
            db.admins.push(existing);
          }
          addAuditLog(db, existing, 'ADMIN_LOGIN', 'admin', existing.adminId, 'Administrator signed in via server credentials.');
          return stripAdmin(existing);
        });
      } else {
        const matched = await readDb((db) => {
          const found = db.admins.find((a) => a.email === email);
          if (!found || !verifyPassword(password, found.passwordHash)) return null;
          return found;
        });
        if (matched) {
          adminPublic = await withTransaction((db) => {
            const found = findAdmin(db, matched.adminId);
            if (!found) return null;
            addAuditLog(db, found, 'ADMIN_LOGIN', 'admin', found.adminId, 'Administrator signed in.');
            return stripAdmin(found);
          });
        }
      }

      if (!adminPublic) {
        res.status(401).json({ error: 'Invalid administrator email or password.' });
        return;
      }

      const token = signSession('admin', adminPublic.adminId);
      res.json({ token, admin: adminPublic });
    } catch {
      res.status(500).json({ error: 'Admin sign in failed.' });
    }
  });

  router.post('/admin/logout', (req: AuthedRequest, res) => {
    const token = extractBearer(req);
    if (token) revokeSession(token);
    res.json({ ok: true });
  });

  router.get('/admin/me', requireAdmin, async (req: AuthedRequest, res) => {
    const admin = await readDb((db) => {
      const found = findAdmin(db, req.authAdminId!);
      return found ? stripAdmin(found) : null;
    });
    if (!admin) {
      res.status(404).json({ error: 'Admin not found.' });
      return;
    }
    res.json({ admin });
  });

  // ==================== USER DASHBOARD & WALLET ====================
  router.get('/user/dashboard', requireUser, async (req: AuthedRequest, res) => {
    try {
      const payload = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        return buildUserDashboard(db, user);
      });
      res.json(payload);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load dashboard.' });
    }
  });

  router.post('/user/notifications/:id/read', requireUser, async (req: AuthedRequest, res) => {
    await withTransaction((db) => {
      const note = db.notifications.find((n) => n.id === req.params.id && n.userId === req.authUserId);
      if (note) note.read = true;
    });
    res.json({ ok: true });
  });

  router.post('/user/notifications/read-all', requireUser, async (req: AuthedRequest, res) => {
    await withTransaction((db) => {
      for (const n of db.notifications) {
        if (n.userId === req.authUserId) n.read = true;
      }
    });
    res.json({ ok: true });
  });

  router.post('/user/payout-details', requireUser, async (req: AuthedRequest, res) => {
    try {
      const accountHolderName = String(req.body?.accountHolderName ?? '').trim();
      const paymentMethod = String(req.body?.paymentMethod ?? '') as PaymentMethod;
      const mobileAccountNumber = normalizeMobile(String(req.body?.mobileAccountNumber ?? ''));

      if (accountHolderName.length < 2 || accountHolderName.length > 80) {
        res.status(400).json({ error: 'Enter the payout account holder name.' });
        return;
      }
      if (paymentMethod !== 'JazzCash' && paymentMethod !== 'Easypaisa') {
        res.status(400).json({ error: 'Select JazzCash or Easypaisa.' });
        return;
      }
      if (!/^\+?\d{10,15}$/.test(mobileAccountNumber)) {
        res.status(400).json({ error: 'Enter a valid JazzCash or Easypaisa mobile account number.' });
        return;
      }

      const updated = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        user.payoutDetails = {
          accountHolderName,
          paymentMethod,
          mobileAccountNumber,
          updatedAt: new Date().toISOString(),
        };
        return stripUser(user);
      });
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save payout details.' });
    }
  });

  router.post('/user/deposits', requireUser, async (req: AuthedRequest, res) => {
    try {
      const planId = String(req.body?.planId ?? '');
      const paymentMethod = String(req.body?.paymentMethod ?? '') as PaymentMethod;
      const transactionId = String(req.body?.transactionId ?? '').trim();
      const screenshotDataUrl = String(req.body?.screenshotDataUrl ?? '');

      if (paymentMethod !== 'JazzCash' && paymentMethod !== 'Easypaisa') {
        res.status(400).json({ error: 'Select JazzCash or Easypaisa as the payment method.' });
        return;
      }
      if (transactionId.length < 4 || transactionId.length > 64) {
        res.status(400).json({ error: 'Enter a valid payment Transaction ID.' });
        return;
      }

      let screenshotFile: string | null = null;
      if (!screenshotDataUrl) {
        res.status(400).json({ error: 'Please upload your payment screenshot before submitting.' });
        return;
      }
      screenshotFile = saveValidatedImageDataUrl(screenshotDataUrl);

      const deposit = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');

        const plan = db.plans.find((p) => p.id === planId && p.active);
        if (!plan) throw new Error('Selected VIP plan is not available.');

        const hasExpiredThisPlan = db.investments.some(
          (i) => i.userId === user.userId && i.planId === plan.id && i.status === 'expired'
        );
        if (hasExpiredThisPlan) {
          throw new Error('This VIP plan has previously expired and cannot be repurchased.');
        }

        if (plan.amount < db.settings.minDeposit || plan.amount > db.settings.maxDeposit) {
          throw new Error(
            `Deposit amount must be between PKR ${db.settings.minDeposit.toLocaleString()} and PKR ${db.settings.maxDeposit.toLocaleString()}.`
          );
        }

        const dupTxn = db.deposits.some(
          (d) => d.transactionId.toLowerCase() === transactionId.toLowerCase() && d.status !== 'rejected'
        );
        if (dupTxn) {
          throw new Error('This Transaction ID has already been submitted.');
        }

        const rec = {
          id: generateId('dep'),
          userId: user.userId,
          userName: user.fullName,
          planId: plan.id,
          planName: plan.name,
          amount: plan.amount,
          paymentMethod,
          transactionId,
          screenshotFile,
          status: 'pending' as const,
          adminNote: null,
          reviewedByAdminId: null,
          reviewedAt: null,
          createdAt: new Date().toISOString(),
        };
        db.deposits.unshift(rec);

        addNotification(
          db,
          user.userId,
          'Deposit Request Submitted',
          `Your ${paymentMethod} deposit of PKR ${plan.amount.toLocaleString()} for ${plan.name} (TID: ${transactionId}) is pending admin verification.`,
          'info'
        );

        dispatchAdminAlert(db, {
          eventType: 'deposit_request',
          title: 'New Deposit Request',
          message: `${user.fullName} (${user.userId}) submitted PKR ${plan.amount.toLocaleString()} via ${paymentMethod} (TID: ${transactionId})`,
          targetSection: 'deposits',
          data: {
            userId: user.userId,
            userName: user.fullName,
            amount: plan.amount,
            method: paymentMethod,
          },
        });

        return rec;
      });

      res.status(201).json({ deposit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit deposit.' });
    }
  });

  // Activate a VIP plan directly using available wallet balance (atomic, with tiered referral commission)
  router.post('/user/investments/purchase', requireUser, async (req: AuthedRequest, res) => {
    try {
      const planId = String(req.body?.planId ?? '');
      const result = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        const plan = db.plans.find((p) => p.id === planId && p.active);
        if (!plan) throw new Error('Selected VIP plan is not available.');

        const hasExpiredThisPlan = db.investments.some(
          (i) => i.userId === user.userId && i.planId === plan.id && i.status === 'expired'
        );
        if (hasExpiredThisPlan) {
          throw new Error('This VIP plan has previously expired and cannot be repurchased.');
        }

        if (user.walletBalance < plan.amount) {
          throw new Error(
            `Insufficient wallet balance. Required PKR ${plan.amount.toLocaleString()}, available PKR ${user.walletBalance.toLocaleString()}. Use Deposit to fund this plan.`
          );
        }

        user.walletBalance = roundMoney(user.walletBalance - plan.amount);
        const investment = createInvestmentForPlan(db, user, plan.id, null);

        addWalletTx(db, {
          userId: user.userId,
          type: 'plan_purchase',
          amount: plan.amount,
          direction: 'debit',
          balanceAfter: user.walletBalance,
          referenceId: investment.id,
          description: `Activated ${plan.name} using wallet balance`,
          status: 'completed',
          adminId: null,
        });

        payReferralCommissionOnce(db, user, investment, null, null);

        addNotification(
          db,
          user.userId,
          'VIP Plan Activated',
          `${plan.name} is now active until ${new Date(investment.expiresAt).toLocaleDateString()}. Daily allowance: ${plan.dailyAds} ads.`,
          'success'
        );

        return { investment, user: stripUser(user) };
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to activate plan.' });
    }
  });

  router.post('/user/withdrawals', requireUser, async (req: AuthedRequest, res) => {
    try {
      const amountRaw = Number(req.body?.amount);
      const amount = roundMoney(amountRaw);
      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ error: 'Enter a valid withdrawal amount.' });
        return;
      }

      const result = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');

        if (!user.payoutDetails) {
          throw new Error('Please save your JazzCash or Easypaisa payout details first.');
        }
        if (amount < db.settings.minWithdrawal || amount > db.settings.maxDailyWithdrawal) {
          throw new Error(
            `Withdrawal amount must be between PKR ${db.settings.minWithdrawal.toLocaleString()} and PKR ${db.settings.maxDailyWithdrawal.toLocaleString()}.`
          );
        }

        // Prevent duplicate/concurrent pending withdrawal requests
        const pendingWithdrawal = db.withdrawals.find(
          (w) => w.userId === user.userId && w.status === 'pending'
        );
        if (pendingWithdrawal) {
          throw new Error(
            `You already have a pending withdrawal request (PKR ${pendingWithdrawal.amount.toLocaleString()}) awaiting admin approval.`
          );
        }

        // Enforce strict 24-hour cooldown starting AFTER admin approval
        const lastApproved = db.withdrawals
          .filter((w) => w.userId === user.userId && w.status === 'approved')
          .sort(
            (a, b) =>
              Date.parse(b.reviewedAt ?? b.createdAt) - Date.parse(a.reviewedAt ?? a.createdAt)
          )[0];

        if (lastApproved) {
          const approvedAtMs = Date.parse(lastApproved.reviewedAt ?? lastApproved.createdAt);
          const cooldownMs = 24 * 60 * 60 * 1000;
          const remainingMs = approvedAtMs + cooldownMs - Date.now();
          if (Number.isFinite(approvedAtMs) && remainingMs > 0) {
            const hrs = Math.floor(remainingMs / (60 * 60 * 1000));
            const mins = Math.ceil((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
            throw new Error(
              `24-hour withdrawal cooldown active after admin approval. Next withdrawal available in ${hrs}h ${mins}m.`
            );
          }
        }

        // Enforce mandatory VIP 1+ referral rule starting from 6th withdrawal onward
        const withdrawalGate = getUserWithdrawalGate(db, user);
        if (!withdrawalGate.canWithdrawByReferralRule) {
          throw new Error(
            `After ${withdrawalGate.freeLimit} withdrawals, 1 new VIP 1 (or higher) referral with an admin-approved deposit is required to unlock your next withdrawal.`
          );
        }

        const todayKey = getDateKey();
        const withdrawnToday = roundMoney(
          db.withdrawals
            .filter((w) => w.userId === user.userId && w.status !== 'rejected' && getDateKey(new Date(w.createdAt)) === todayKey)
            .reduce((sum, w) => sum + w.amount, 0)
        );
        if (withdrawnToday + amount > db.settings.maxDailyWithdrawal) {
          const remaining = Math.max(0, roundMoney(db.settings.maxDailyWithdrawal - withdrawnToday));
          throw new Error(
            `Daily withdrawal limit is PKR ${db.settings.maxDailyWithdrawal.toLocaleString()}. Remaining today: PKR ${remaining.toLocaleString()}.`
          );
        }

        if (amount > user.walletBalance) {
          throw new Error(`Insufficient available balance. Available: PKR ${user.walletBalance.toLocaleString()}.`);
        }

        // Reserve funds atomically to prevent duplicate deductions
        user.walletBalance = roundMoney(user.walletBalance - amount);
        user.reservedBalance = roundMoney(user.reservedBalance + amount);

        const wr = {
          id: generateId('wd'),
          userId: user.userId,
          userName: user.fullName,
          amount,
          accountHolderName: user.payoutDetails.accountHolderName,
          paymentMethod: user.payoutDetails.paymentMethod,
          mobileAccountNumber: user.payoutDetails.mobileAccountNumber,
          status: 'pending' as const,
          payoutReference: null,
          adminNote: null,
          reviewedByAdminId: null,
          reviewedAt: null,
          createdAt: new Date().toISOString(),
        };
        db.withdrawals.unshift(wr);

        addWalletTx(db, {
          userId: user.userId,
          type: 'withdrawal_requested',
          amount,
          direction: 'debit',
          balanceAfter: user.walletBalance,
          referenceId: wr.id,
          description: `Withdrawal reserved for ${user.payoutDetails.paymentMethod} (${user.payoutDetails.mobileAccountNumber})`,
          status: 'pending',
          adminId: null,
        });

        addNotification(
          db,
          user.userId,
          'Withdrawal Request Submitted',
          `PKR ${amount.toLocaleString()} has been reserved and sent for administrator approval.`,
          'info'
        );

        dispatchAdminAlert(db, {
          eventType: 'withdrawal_request',
          title: 'New Withdrawal Request',
          message: `${user.fullName} (${user.userId}) requested PKR ${amount.toLocaleString()} to ${user.payoutDetails.paymentMethod} (${user.payoutDetails.mobileAccountNumber})`,
          targetSection: 'withdrawals',
          data: {
            userId: user.userId,
            userName: user.fullName,
            amount,
            method: user.payoutDetails.paymentMethod,
          },
        });

        return { withdrawal: wr, user: stripUser(user) };
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit withdrawal.' });
    }
  });

  // ==================== ADVERTISING REWARD SYSTEM ====================
  const findCampaignForInvestment = (db: DatabaseSchema, inv: InvestmentRecord) => {
    return (
      db.adCampaigns.find((a) => a.active && a.minPlanTier === inv.planTier && a.maxPlanTier === inv.planTier) ??
      db.adCampaigns.find((a) => a.active && a.minPlanTier <= inv.planTier && a.maxPlanTier >= inv.planTier) ??
      db.adCampaigns.find((a) => a.active) ??
      null
    );
  };

  const getUsedSlotIndicesForInvestment = (
    db: DatabaseSchema,
    userId: string,
    inv: InvestmentRecord,
    dateKey: string
  ): Set<number> => {
    const used = new Set<number>();
    const list = db.adCompletions
      .filter((c) => c.userId === userId && c.investmentId === inv.id && c.dateKey === dateKey)
      .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
    for (const c of list) {
      if (typeof c.slotIndex === 'number' && c.slotIndex >= 1 && c.slotIndex <= inv.dailyAds) {
        used.add(c.slotIndex);
      }
    }
    for (const c of list) {
      if (typeof c.slotIndex !== 'number') {
        for (let s = 1; s <= inv.dailyAds; s++) {
          if (!used.has(s)) {
            used.add(s);
            break;
          }
        }
      }
    }
    return used;
  };

  router.get('/user/ads', requireUser, async (req: AuthedRequest, res) => {
    try {
      const data = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        const todayKey = getDateKey();
        const nowMs = Date.now();
        const cycleMs = 24 * 60 * 60 * 1000;
        const activeInvestments = db.investments
          .filter((i) => i.userId === user.userId && i.status === 'active')
          .sort((a, b) => a.planTier - b.planTier || Date.parse(a.startedAt) - Date.parse(b.startedAt));

        const dailyLimit = activeInvestments.reduce((s, i) => s + i.dailyAds, 0);
        const completedToday = db.adCompletions.filter((c) => c.userId === user.userId && c.dateKey === todayKey);

        const orderedCampaignSlots: Array<
          ReturnType<typeof Object.assign> & {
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
        > = [];

        let globalOrder = 0;
        let markedNext = false;

        for (const inv of activeInvestments) {
          const tierAd = findCampaignForInvestment(db, inv);
          if (!tierAd) continue;
          const usedSlots = getUsedSlotIndicesForInvestment(db, user.userId, inv, todayKey);
          const cycleRemainingMs = inv.lastQuotaCompletedAt
            ? Math.max(0, Date.parse(inv.lastQuotaCompletedAt) + cycleMs - nowMs)
            : 0;
          const cycleLocked = cycleRemainingMs > 0;
          const estimatedReward = computeNextAdRewardForInvestment(db, inv, tierAd.rewardOverride);

          for (let slotIndex = 1; slotIndex <= inv.dailyAds; slotIndex++) {
            globalOrder += 1;
            const slotCompleted = usedSlots.has(slotIndex);
            const isSlotCycleLocked = !slotCompleted && cycleLocked;
            const isNextInOrder = !markedNext && !slotCompleted && !isSlotCycleLocked;
            if (isNextInOrder) markedNext = true;

            orderedCampaignSlots.push({
              ...tierAd,
              slotKey: `${inv.id}::${todayKey}::slot-${slotIndex}`,
              slotIndex,
              slotTotal: inv.dailyAds,
              globalOrder,
              investmentId: inv.id,
              planName: inv.planName,
              planTier: inv.planTier,
              completedToday: slotCompleted,
              cycleLocked: isSlotCycleLocked,
              cycleRemainingMs: isSlotCycleLocked ? cycleRemainingMs : 0,
              isNextInOrder,
              estimatedReward,
            });
          }
        }

        return {
          dateKey: todayKey,
          hasActivePlan: activeInvestments.length > 0,
          activePlanSummary: activeInvestments.map((i) => {
            const cycleRem = i.lastQuotaCompletedAt
              ? Math.max(0, Date.parse(i.lastQuotaCompletedAt) + cycleMs - nowMs)
              : 0;
            return {
              id: i.id,
              planName: i.planName,
              planTier: i.planTier,
              dailyAds: i.dailyAds,
              rewardPerAd: i.rewardPerAd,
              completedToday: completedToday.filter((c) => c.investmentId === i.id).length,
              cycleRemainingMs: cycleRem,
              expiresAt: i.expiresAt,
            };
          }),
          dailyLimit,
          completedTodayCount: completedToday.length,
          remainingToday: Math.max(0, dailyLimit - completedToday.length),
          earnedToday: roundMoney(
            completedToday.filter((c) => c.payoutStatus === 'credited').reduce((s, c) => s + c.rewardAmount, 0)
          ),
          pendingPoolToday: roundMoney(
            completedToday.filter((c) => c.payoutStatus === 'pending_revenue_pool').reduce((s, c) => s + c.rewardAmount, 0)
          ),
          totalEarned: user.totalAdRewards,
          enforceRevenuePoolCap: db.settings.enforceRevenuePoolCap,
          adRevenuePoolBalance: db.settings.adRevenuePoolBalance,
          campaigns: orderedCampaignSlots,
          recentCompletions: db.adCompletions
            .filter((c) => c.userId === user.userId)
            .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))
            .slice(0, 30),
        };
      });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load advertisements.' });
    }
  });

  router.post('/user/ads/:adId/start', requireUser, async (req: AuthedRequest, res) => {
    try {
      const adId = String(req.params.adId);
      const requestedInvId = typeof req.body?.investmentId === 'string' ? req.body.investmentId : null;
      const requestedSlotIndex = Number.isFinite(Number(req.body?.slotIndex))
        ? Math.floor(Number(req.body.slotIndex))
        : null;

      const view = await readDb((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        const todayKey = getDateKey();
        const ad = db.adCampaigns.find((a) => a.id === adId && a.active);
        if (!ad) throw new Error('This advertisement is no longer active.');

        const activeInvestments = db.investments
          .filter((i) => i.userId === user.userId && i.status === 'active')
          .sort((a, b) => a.planTier - b.planTier || Date.parse(a.startedAt) - Date.parse(b.startedAt));
        if (activeInvestments.length === 0) {
          throw new Error('Activate a VIP plan to unlock daily advertising rewards.');
        }

        const nowMs = Date.now();
        const cycleMs = 24 * 60 * 60 * 1000;

        let targetInv: InvestmentRecord | null = null;
        if (requestedInvId) {
          targetInv = activeInvestments.find((i) => i.id === requestedInvId) ?? null;
          if (!targetInv) {
            throw new Error('Selected VIP plan slot is no longer active.');
          }
          if (targetInv.lastQuotaCompletedAt) {
            const completedAtMs = Date.parse(targetInv.lastQuotaCompletedAt);
            if (nowMs - completedAtMs < cycleMs) {
              const remainingMs = cycleMs - (nowMs - completedAtMs);
              const remHours = Math.floor(remainingMs / (60 * 60 * 1000));
              const remMins = Math.ceil((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
              throw new Error(
                `24-hour ad availability cycle active for ${targetInv.planName}. Next ad session unlocks in ${remHours}h ${remMins}m.`
              );
            }
          }
        } else {
          for (const inv of activeInvestments) {
            const used = getUsedSlotIndicesForInvestment(db, user.userId, inv, todayKey);
            if (used.size < inv.dailyAds) {
              if (inv.lastQuotaCompletedAt && nowMs - Date.parse(inv.lastQuotaCompletedAt) < cycleMs) {
                continue;
              }
              targetInv = inv;
              break;
            }
          }
          if (!targetInv) {
            throw new Error(
              '24-hour ad availability cycle active or daily quota completed. Your next ad session unlocks 24 hours after your previous completed cycle.'
            );
          }
        }

        const usedSlots = getUsedSlotIndicesForInvestment(db, user.userId, targetInv, todayKey);
        if (usedSlots.size >= targetInv.dailyAds) {
          throw new Error(`All ${targetInv.dailyAds} daily ads for ${targetInv.planName} are already completed today.`);
        }

        let targetSlotIndex: number | null = null;
        if (requestedSlotIndex !== null) {
          if (requestedSlotIndex < 1 || requestedSlotIndex > targetInv.dailyAds) {
            throw new Error('Invalid daily ad slot selected.');
          }
          if (usedSlots.has(requestedSlotIndex)) {
            throw new Error(`Ad #${requestedSlotIndex} for ${targetInv.planName} has already been completed today.`);
          }
          targetSlotIndex = requestedSlotIndex;
        } else {
          for (let s = 1; s <= targetInv.dailyAds; s++) {
            if (!usedSlots.has(s)) {
              targetSlotIndex = s;
              break;
            }
          }
        }

        if (!targetSlotIndex) {
          throw new Error('No remaining ad slots available for this VIP plan today.');
        }

        const slotKey = `${targetInv.id}::${todayKey}::slot-${targetSlotIndex}`;
        const rewardAmount = computeNextAdRewardForInvestment(db, targetInv, ad.rewardOverride);
        return createAdViewToken({
          userId: user.userId,
          investmentId: targetInv.id,
          adId: ad.id,
          slotIndex: targetSlotIndex,
          slotKey,
          dateKey: todayKey,
          durationSeconds: ad.durationSeconds,
          startedAtMs: Date.now(),
          rewardAmount,
        });
      });

      res.json({
        viewToken: view.token,
        durationSeconds: view.durationSeconds,
        rewardAmount: view.rewardAmount,
        slotIndex: view.slotIndex,
        slotKey: view.slotKey,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start advertisement.' });
    }
  });

  router.post('/user/ads/:adId/complete', requireUser, async (req: AuthedRequest, res) => {
    try {
      const adId = String(req.params.adId);
      const viewToken = String(req.body?.viewToken ?? '');
      const view = consumeAdViewToken(viewToken);
      if (!view || view.userId !== req.authUserId || view.adId !== adId) {
        res.status(400).json({ error: 'Invalid or expired advertisement session. Please start the ad again.' });
        return;
      }

      const elapsedSeconds = (Date.now() - view.startedAtMs) / 1000;
      if (elapsedSeconds < view.durationSeconds - 0.5) {
        res.status(400).json({
          error: `Please complete viewing the advertisement (${Math.ceil(view.durationSeconds - elapsedSeconds)}s remaining).`,
        });
        return;
      }

      const result = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        const ad = db.adCampaigns.find((a) => a.id === adId && a.active);
        if (!ad) throw new Error('Advertisement is no longer active.');
        const inv = db.investments.find((i) => i.id === view.investmentId && i.userId === user.userId && i.status === 'active');
        if (!inv) throw new Error('Associated VIP plan is no longer active.');

        const usedSlots = getUsedSlotIndicesForInvestment(db, user.userId, inv, view.dateKey);
        if (usedSlots.has(view.slotIndex)) {
          throw new Error('Reward already recorded for this advertisement slot today.');
        }

        if (usedSlots.size >= inv.dailyAds) {
          throw new Error('Daily advertisement limit reached for this VIP plan.');
        }

        if (usedSlots.size + 1 >= inv.dailyAds) {
          inv.lastQuotaCompletedAt = new Date().toISOString();
        }

        const rewardAmount = computeNextAdRewardForInvestment(db, inv, ad.rewardOverride);

        const completion = {
          id: generateId('adc'),
          userId: user.userId,
          investmentId: inv.id,
          adId: ad.id,
          slotIndex: view.slotIndex,
          slotKey: view.slotKey,
          adTitle: `${ad.title} (#${view.slotIndex}/${inv.dailyAds})`,
          dateKey: view.dateKey,
          durationSeconds: ad.durationSeconds,
          rewardAmount,
          payoutStatus: 'credited' as const,
          completedAt: new Date().toISOString(),
        };
        db.adCompletions.unshift(completion);

        db.settings.totalRevenueDisbursed = roundMoney(db.settings.totalRevenueDisbursed + rewardAmount);
        user.walletBalance = roundMoney(user.walletBalance + rewardAmount);
        user.totalAdRewards = roundMoney(user.totalAdRewards + rewardAmount);
        inv.totalEarned = roundMoney(inv.totalEarned + rewardAmount);

        addWalletTx(db, {
          userId: user.userId,
          type: 'ad_reward',
          amount: rewardAmount,
          direction: 'credit',
          balanceAfter: user.walletBalance,
          referenceId: completion.id,
          description: `Ad #${view.slotIndex}/${inv.dailyAds} reward: ${ad.title} (${inv.planName})`,
          status: 'credited',
          adminId: null,
        });
        payDailyReferralCommission(db, user, inv, completion, null);

        return { completion, walletBalance: user.walletBalance };
      });

      deleteAdViewToken(viewToken);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to record ad completion.' });
    }
  });

  // ==================== USER SUPPORT CHAT ====================
  router.get('/user/support/tickets', requireUser, async (req: AuthedRequest, res) => {
    const data = await readDb((db) => {
      const tickets = db.supportTickets
        .filter((t) => t.userId === req.authUserId)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const messagesByTicket: Record<string, SupportMessage[]> = {};
      for (const t of tickets) {
        messagesByTicket[t.id] = db.supportMessages
          .filter((m) => m.ticketId === t.id)
          .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      }
      return {
        tickets,
        messagesByTicket,
        supportOnline: db.settings.supportOnline,
        supportStatusNote: db.settings.supportStatusNote,
      };
    });
    res.json(data);
  });

  router.post('/user/support/tickets', requireUser, async (req: AuthedRequest, res) => {
    try {
      const subject = String(req.body?.subject ?? 'General Inquiry').trim().slice(0, 120) || 'General Inquiry';
      const message = String(req.body?.message ?? '').trim();
      const screenshotDataUrl = req.body?.screenshotDataUrl ? String(req.body.screenshotDataUrl) : '';

      if (message.length < 1 && !screenshotDataUrl) {
        res.status(400).json({ error: 'Please type a message or attach a screenshot.' });
        return;
      }

      const screenshotFile = screenshotDataUrl ? saveValidatedImageDataUrl(screenshotDataUrl) : null;

      const result = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        const now = new Date().toISOString();
        const ticketId = `TKT-${db.counters.ticketSeq++}`;
        const ticket: SupportTicket = {
          id: ticketId,
          userId: user.userId,
          userName: user.fullName,
          subject,
          status: 'open',
          unreadByAdmin: 1,
          unreadByUser: 0,
          createdAt: now,
          updatedAt: now,
          resolvedAt: null,
        };
        db.supportTickets.unshift(ticket);

        const msg: SupportMessage = {
          id: generateId('msg'),
          ticketId,
          senderRole: 'user',
          senderId: user.userId,
          senderName: user.fullName,
          message: message || 'Attached screenshot',
          screenshotFile,
          createdAt: now,
        };
        db.supportMessages.push(msg);

        dispatchAdminAlert(db, {
          eventType: 'support_message',
          title: 'New Customer Support Chat',
          message: `${user.fullName} (${user.userId}): "${(message || 'Attached screenshot').slice(0, 80)}"`,
          targetSection: 'support',
          data: {
            userId: user.userId,
            userName: user.fullName,
            preview: (message || 'Attached screenshot').slice(0, 80),
          },
        });

        return { ticket, message: msg };
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create support ticket.' });
    }
  });

  router.post('/user/support/tickets/:ticketId/messages', requireUser, async (req: AuthedRequest, res) => {
    try {
      const ticketId = String(req.params.ticketId);
      const message = String(req.body?.message ?? '').trim();
      const screenshotDataUrl = req.body?.screenshotDataUrl ? String(req.body.screenshotDataUrl) : '';
      if (message.length < 1 && !screenshotDataUrl) {
        res.status(400).json({ error: 'Enter a message or attach a screenshot.' });
        return;
      }
      const screenshotFile = screenshotDataUrl ? saveValidatedImageDataUrl(screenshotDataUrl) : null;

      const msg = await withTransaction((db) => {
        const user = findUser(db, req.authUserId!);
        if (!user) throw new Error('Account not found.');
        const ticket = db.supportTickets.find((t) => t.id === ticketId && t.userId === user.userId);
        if (!ticket) throw new Error('Support ticket not found.');

        const now = new Date().toISOString();
        ticket.updatedAt = now;
        ticket.unreadByAdmin += 1;
        if (ticket.status === 'resolved') ticket.status = 'open';

        const created: SupportMessage = {
          id: generateId('msg'),
          ticketId,
          senderRole: 'user',
          senderId: user.userId,
          senderName: user.fullName,
          message: message || 'Attached screenshot',
          screenshotFile,
          createdAt: now,
        };
        db.supportMessages.push(created);

        dispatchAdminAlert(db, {
          eventType: 'support_message',
          title: 'Customer Support Message',
          message: `${user.fullName} (${user.userId}) in ${ticket.id}: "${(message || 'Attached screenshot').slice(0, 80)}"`,
          targetSection: 'support',
          data: {
            userId: user.userId,
            userName: user.fullName,
            preview: (message || 'Attached screenshot').slice(0, 80),
          },
        });

        return created;
      });
      res.status(201).json({ message: msg });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to send message.' });
    }
  });

  // ==================== ADMIN ENDPOINTS ====================
  router.get('/admin/overview', requireAdmin, async (req: AuthedRequest, res) => {
    const range = typeof req.query.range === 'string' ? req.query.range : 'all';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const bounds = getRangeBounds(range, from, to);
    const todayBounds = getRangeBounds('today');

    const payload = await readDb((db): AdminOverviewPayload => {
      const usersInRange = db.users.filter((u) => inRange(u.createdAt, bounds));
      const depositsInRange = db.deposits.filter((d) => inRange(d.createdAt, bounds));
      const withdrawalsInRange = db.withdrawals.filter((w) => inRange(w.createdAt, bounds));
      const investmentsInRange = db.investments.filter((i) => inRange(i.startedAt, bounds));
      const referralsInRange = db.referrals.filter((r) => inRange(r.createdAt, bounds));
      const adsInRange = db.adCompletions.filter((a) => inRange(a.completedAt, bounds));
      const ticketsInRange = db.supportTickets.filter((t) => inRange(t.createdAt, bounds));

      const activeVipMemberIds = new Set(
        db.investments.filter((i) => i.status === 'active').map((i) => i.userId)
      );

      // Build last 7 days financial chart series
      const dailySeries: AdminOverviewPayload['dailySeries'] = [];
      const dayMs = 24 * 60 * 60 * 1000;
      for (let i = 6; i >= 0; i--) {
        const key = getDateKey(new Date(Date.now() - i * dayMs));
        const deposits = roundMoney(
          db.deposits
            .filter((d) => d.status === 'approved' && getDateKey(new Date(d.createdAt)) === key)
            .reduce((s, d) => s + d.amount, 0)
        );
        const withdrawals = roundMoney(
          db.withdrawals
            .filter((w) => w.status === 'approved' && getDateKey(new Date(w.createdAt)) === key)
            .reduce((s, w) => s + w.amount, 0)
        );
        const adRewards = roundMoney(
          db.adCompletions
            .filter((c) => c.payoutStatus === 'credited' && c.dateKey === key)
            .reduce((s, c) => s + c.rewardAmount, 0)
        );
        const referrals = roundMoney(
          db.referrals
            .filter((r) => getDateKey(new Date(r.createdAt)) === key)
            .reduce((s, r) => s + r.commissionAmount, 0)
        );
        dailySeries.push({ date: key.slice(5), deposits, withdrawals, adRewards, referrals });
      }

      return {
        metrics: {
          totalRegisteredUsers: range === 'all' ? db.users.length : usersInRange.length,
          todayNewUsers: db.users.filter((u) => inRange(u.createdAt, todayBounds)).length,
          totalActiveVipMembers: activeVipMemberIds.size,
          totalInvestments: roundMoney(investmentsInRange.reduce((s, i) => s + i.amount, 0)),
          todayInvestments: roundMoney(
            db.investments.filter((i) => inRange(i.startedAt, todayBounds)).reduce((s, i) => s + i.amount, 0)
          ),
          totalDeposits: roundMoney(depositsInRange.reduce((s, d) => s + d.amount, 0)),
          pendingDeposits: depositsInRange.filter((d) => d.status === 'pending').length,
          approvedDeposits: roundMoney(
            depositsInRange.filter((d) => d.status === 'approved').reduce((s, d) => s + d.amount, 0)
          ),
          totalWithdrawals: roundMoney(withdrawalsInRange.reduce((s, w) => s + w.amount, 0)),
          pendingWithdrawals: withdrawalsInRange.filter((w) => w.status === 'pending').length,
          approvedWithdrawals: roundMoney(
            withdrawalsInRange.filter((w) => w.status === 'approved').reduce((s, w) => s + w.amount, 0)
          ),
          totalReferralCommissions: roundMoney(referralsInRange.reduce((s, r) => s + r.commissionAmount, 0)),
          totalAdRewards: roundMoney(
            adsInRange.filter((a) => a.payoutStatus === 'credited').reduce((s, a) => s + a.rewardAmount, 0)
          ),
          pendingPoolAdRewards: roundMoney(
            db.adCompletions.filter((a) => a.payoutStatus === 'pending_revenue_pool').reduce((s, a) => s + a.rewardAmount, 0)
          ),
          totalSupportTickets: ticketsInRange.length,
          openSupportTickets: db.supportTickets.filter((t) => t.status !== 'resolved').length,
        },
        revenuePool: {
          balance: db.settings.adRevenuePoolBalance,
          totalDeposited: db.settings.totalRevenueDeposited,
          totalDisbursed: db.settings.totalRevenueDisbursed,
          enforceCap: db.settings.enforceRevenuePoolCap,
        },
        dailySeries,
      };
    });
    res.json(payload);
  });

  router.get('/admin/users', requireAdmin, async (req: AuthedRequest, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const users = await readDb((db) =>
      db.users
        .filter((u) => {
          if (!q) return true;
          return (
            u.userId.toLowerCase().includes(q) ||
            u.fullName.toLowerCase().includes(q) ||
            u.mobileNumber.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(stripUser)
    );
    res.json({ users });
  });

  router.get('/admin/users/:userId/profile', requireAdmin, async (req: AuthedRequest, res) => {
    const targetId = String(req.params.userId).trim().toUpperCase();
    const profile = await readDb((db): AdminUserProfilePayload | null => {
      const user = db.users.find((u) => u.userId.toUpperCase() === targetId);
      if (!user) return null;
      const referrerObj = user.referredByUserId
        ? db.users.find((u) => u.userId === user.referredByUserId)
        : undefined;
      const investments = db.investments
        .filter((i) => i.userId === user.userId)
        .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
      return {
        user: stripUser(user),
        referrer: referrerObj
          ? { userId: referrerObj.userId, fullName: referrerObj.fullName, mobileNumber: referrerObj.mobileNumber }
          : null,
        referredUsers: db.users
          .filter((u) => u.referredByUserId === user.userId)
          .map((u) => ({
            userId: u.userId,
            fullName: u.fullName,
            mobileNumber: u.mobileNumber,
            createdAt: u.createdAt,
          })),
        investments,
        activeInvestments: investments.filter((i) => i.status === 'active'),
        dailyAdActivity: db.adCompletions
          .filter((c) => c.userId === user.userId)
          .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt)),
        deposits: db.deposits
          .filter((d) => d.userId === user.userId)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        withdrawals: db.withdrawals
          .filter((w) => w.userId === user.userId)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        transactions: db.transactions
          .filter((t) => t.userId === user.userId)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        referralsEarned: db.referrals
          .filter((r) => r.referrerUserId === user.userId)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        supportTickets: db.supportTickets
          .filter((t) => t.userId === user.userId)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
        withdrawalGate: getUserWithdrawalGate(db, user),
      };
    });
    if (!profile) {
      res.status(404).json({ error: `No member found with User ID "${targetId}".` });
      return;
    }
    res.json(profile);
  });

  router.patch('/admin/users/:userId/status', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const targetId = String(req.params.userId);
      const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
      const updated = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const user = findUser(db, targetId);
        if (!user) throw new Error('User not found.');
        user.status = status;
        addAuditLog(db, admin, 'USER_STATUS_UPDATED', 'user', user.userId, `Set account status to ${status}.`, {
          userId: user.userId,
          status,
        });
        return stripUser(user);
      });
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update user status.' });
    }
  });

  // Deposits Management
  router.get('/admin/deposits', requireAdmin, async (req: AuthedRequest, res) => {
    const status = String(req.query.status ?? 'all');
    const bounds = getRangeBounds(
      typeof req.query.range === 'string' ? req.query.range : 'all',
      typeof req.query.from === 'string' ? req.query.from : undefined,
      typeof req.query.to === 'string' ? req.query.to : undefined
    );
    const deposits = await readDb((db) =>
      db.deposits
        .filter((d) => (status === 'all' || d.status === status) && inRange(d.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    );
    res.json({ deposits });
  });

  router.post('/admin/deposits/:id/approve', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const adminNote = String(req.body?.adminNote ?? '').trim();
      const result = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const deposit = db.deposits.find((d) => d.id === req.params.id);
        if (!deposit) throw new Error('Deposit request not found.');
        if (deposit.status !== 'pending') throw new Error(`Deposit is already ${deposit.status}.`);

        const user = findUser(db, deposit.userId);
        if (!user) throw new Error('User account not found.');

        const now = new Date().toISOString();
        deposit.status = 'approved';
        deposit.adminNote = adminNote || 'Payment verified and VIP plan activated.';
        deposit.reviewedByAdminId = admin.adminId;
        deposit.reviewedAt = now;

        // Credit deposit record and immediately allocate to selected VIP Plan atomically
        user.walletBalance = roundMoney(user.walletBalance + deposit.amount);
        addWalletTx(db, {
          userId: user.userId,
          type: 'deposit_approved',
          amount: deposit.amount,
          direction: 'credit',
          balanceAfter: user.walletBalance,
          referenceId: deposit.id,
          description: `${deposit.paymentMethod} deposit verified (TID: ${deposit.transactionId})`,
          status: 'SUCCESS',
          adminId: admin.adminId,
        });

        user.walletBalance = roundMoney(user.walletBalance - deposit.amount);
        const investment = createInvestmentForPlan(db, user, deposit.planId, deposit.id);
        addWalletTx(db, {
          userId: user.userId,
          type: 'plan_purchase',
          amount: deposit.amount,
          direction: 'debit',
          balanceAfter: user.walletBalance,
          referenceId: investment.id,
          description: `Activated ${investment.planName} from approved deposit ${deposit.transactionId}`,
          status: 'active',
          adminId: admin.adminId,
        });

        const referral = payReferralCommissionOnce(db, user, investment, deposit.id, admin.adminId);

        // Unlock 1 withdrawal for the referrer if they have >= 5 approved withdrawals and need 1 new VIP 1+ referral
        let unlockedReferrerWithdrawal = false;
        if (user.referredByUserId && user.referredByUserId !== user.userId) {
          const referrer = db.users.find((u) => u.userId === user.referredByUserId && u.status === 'active');
          const approvedPlan = db.plans.find((p) => p.id === deposit.planId);
          const isVip1OrHigher = Boolean(approvedPlan ? approvedPlan.tier >= 1 : deposit.amount >= 300);
          if (referrer && isVip1OrHigher) {
            const refGate = getUserWithdrawalGate(db, referrer);
            if (!Array.isArray(referrer.usedReferralDepositIds)) referrer.usedReferralDepositIds = [];
            if (!Array.isArray(referrer.usedReferralUserIds)) referrer.usedReferralUserIds = [];
            const alreadyUsedDeposit = referrer.usedReferralDepositIds.includes(deposit.id);
            const alreadyUsedMember = referrer.usedReferralUserIds.includes(user.userId);
            if (
              refGate.referralRequired &&
              !referrer.withdrawalReferralUnlocked &&
              !alreadyUsedDeposit &&
              !alreadyUsedMember
            ) {
              referrer.withdrawalReferralUnlocked = true;
              referrer.unlockedReferralDepositId = deposit.id;
              referrer.unlockedReferralUserId = user.userId;
              referrer.usedReferralDepositIds.push(deposit.id);
              referrer.usedReferralUserIds.push(user.userId);
              unlockedReferrerWithdrawal = true;

              addNotification(
                db,
                referrer.userId,
                'Next Withdrawal Unlocked',
                `Your referred member ${user.fullName} (${user.userId}) had their ${investment.planName} deposit approved. 1 withdrawal is now unlocked for your account!`,
                'success'
              );
            }
          }
        }

        const approvedAtLabel = new Date().toLocaleString('en-PK', {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        addNotification(
          db,
          user.userId,
          'Deposit Approved',
          `Your deposit of PKR ${deposit.amount.toLocaleString()} (TID: ${deposit.transactionId}) was approved on ${approvedAtLabel}. ${investment.planName} is now active.`,
          'success'
        );

        addAuditLog(
          db,
          admin,
          'DEPOSIT_APPROVED',
          'deposit',
          deposit.id,
          `Approved ${deposit.paymentMethod} TID ${deposit.transactionId}, activated ${investment.planName}${referral ? `, paid PKR ${referral.commissionAmount} referral commission to ${referral.referrerUserId}` : ''}${unlockedReferrerWithdrawal ? `, unlocked 1 withdrawal for referrer` : ''}.`,
          { userId: user.userId, amount: deposit.amount, status: 'SUCCESS' }
        );

        return { deposit, investment, referral, unlockedReferrerWithdrawal };
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to approve deposit.' });
    }
  });

  router.post('/admin/deposits/:id/reject', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const adminNote = String(req.body?.adminNote ?? '').trim() || 'Transaction could not be verified.';
      const deposit = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const found = db.deposits.find((d) => d.id === req.params.id);
        if (!found) throw new Error('Deposit request not found.');
        if (found.status !== 'pending') throw new Error(`Deposit is already ${found.status}.`);
        found.status = 'rejected';
        found.adminNote = adminNote;
        found.reviewedByAdminId = admin.adminId;
        found.reviewedAt = new Date().toISOString();

        addNotification(
          db,
          found.userId,
          'Deposit Rejected',
          `Your PKR ${found.amount.toLocaleString()} deposit (${found.transactionId}) was rejected. Reason: ${adminNote}`,
          'error'
        );
        addAuditLog(db, admin, 'DEPOSIT_REJECTED', 'deposit', found.id, `Rejected TID ${found.transactionId}. Reason: ${adminNote}`, {
          userId: found.userId,
          amount: found.amount,
          status: 'rejected',
        });
        return found;
      });
      res.json({ deposit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to reject deposit.' });
    }
  });

  // Withdrawals Management
  router.get('/admin/withdrawals', requireAdmin, async (req: AuthedRequest, res) => {
    const status = String(req.query.status ?? 'all');
    const bounds = getRangeBounds(
      typeof req.query.range === 'string' ? req.query.range : 'all',
      typeof req.query.from === 'string' ? req.query.from : undefined,
      typeof req.query.to === 'string' ? req.query.to : undefined
    );
    const withdrawals = await readDb((db) =>
      db.withdrawals
        .filter((w) => (status === 'all' || w.status === status) && inRange(w.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    );
    res.json({ withdrawals });
  });

  router.post('/admin/withdrawals/:id/approve', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const payoutReference = String(req.body?.payoutReference ?? '').trim() || `PAY-${Date.now().toString(36).toUpperCase()}`;
      const adminNote = String(req.body?.adminNote ?? '').trim() || 'Payout transferred successfully.';
      const withdrawal = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const wr = db.withdrawals.find((w) => w.id === req.params.id);
        if (!wr) throw new Error('Withdrawal not found.');
        if (wr.status !== 'pending') throw new Error(`Withdrawal is already ${wr.status}.`);
        const user = findUser(db, wr.userId);
        if (!user) throw new Error('User not found.');

        wr.status = 'approved';
        wr.payoutReference = payoutReference;
        wr.adminNote = adminNote;
        wr.reviewedByAdminId = admin.adminId;
        wr.reviewedAt = new Date().toISOString();

        user.reservedBalance = Math.max(0, roundMoney(user.reservedBalance - wr.amount));
        user.totalWithdrawn = roundMoney(user.totalWithdrawn + wr.amount);
        const completedWithdrawals = db.withdrawals.filter(
          (w) => w.userId === user.userId && w.status === 'approved'
        ).length;
        user.approvedWithdrawalCount = completedWithdrawals;
        if (completedWithdrawals >= FREE_WITHDRAWALS_LIMIT) {
          // Immediately reset referral unlock after this withdrawal completes
          user.withdrawalReferralUnlocked = false;
          user.unlockedReferralDepositId = null;
          user.unlockedReferralUserId = null;
        }

        addWalletTx(db, {
          userId: user.userId,
          type: 'withdrawal_approved',
          amount: wr.amount,
          direction: 'debit',
          balanceAfter: user.walletBalance,
          referenceId: wr.id,
          description: `Withdrawal paid via ${wr.paymentMethod} (${payoutReference})`,
          status: 'approved',
          adminId: admin.adminId,
        });

        const approvedAtLabel = new Date().toLocaleString('en-PK', {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        addNotification(
          db,
          user.userId,
          'Withdrawal Approved',
          `Your withdrawal of PKR ${wr.amount.toLocaleString()} to ${wr.paymentMethod} (${wr.mobileAccountNumber}) was approved on ${approvedAtLabel}. Ref: ${payoutReference}. Your 24-hour withdrawal cooldown timer has started.`,
          'success'
        );

        addAuditLog(
          db,
          admin,
          'WITHDRAWAL_APPROVED',
          'withdrawal',
          wr.id,
          `Approved PKR ${wr.amount} to ${wr.paymentMethod} ${wr.mobileAccountNumber} (Ref: ${payoutReference}).`,
          { userId: user.userId, amount: wr.amount, status: 'approved' }
        );
        return wr;
      });
      res.json({ withdrawal });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to approve withdrawal.' });
    }
  });

  router.post('/admin/withdrawals/:id/reject', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const adminNote = String(req.body?.adminNote ?? '').trim() || 'Withdrawal could not be processed.';
      const withdrawal = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const wr = db.withdrawals.find((w) => w.id === req.params.id);
        if (!wr) throw new Error('Withdrawal not found.');
        if (wr.status !== 'pending') throw new Error(`Withdrawal is already ${wr.status}.`);
        const user = findUser(db, wr.userId);
        if (!user) throw new Error('User not found.');

        wr.status = 'rejected';
        wr.adminNote = adminNote;
        wr.reviewedByAdminId = admin.adminId;
        wr.reviewedAt = new Date().toISOString();

        // Refund reserved amount atomically
        user.reservedBalance = Math.max(0, roundMoney(user.reservedBalance - wr.amount));
        user.walletBalance = roundMoney(user.walletBalance + wr.amount);

        addWalletTx(db, {
          userId: user.userId,
          type: 'withdrawal_rejected_refund',
          amount: wr.amount,
          direction: 'credit',
          balanceAfter: user.walletBalance,
          referenceId: wr.id,
          description: `Refunded rejected withdrawal: ${adminNote}`,
          status: 'refunded',
          adminId: admin.adminId,
        });

        addNotification(
          db,
          user.userId,
          'Withdrawal Rejected & Refunded',
          `PKR ${wr.amount.toLocaleString()} was returned to your wallet balance. Reason: ${adminNote}`,
          'warning'
        );

        addAuditLog(
          db,
          admin,
          'WITHDRAWAL_REJECTED',
          'withdrawal',
          wr.id,
          `Rejected & refunded PKR ${wr.amount}. Reason: ${adminNote}`,
          { userId: user.userId, amount: wr.amount, status: 'rejected' }
        );
        return wr;
      });
      res.json({ withdrawal });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to reject withdrawal.' });
    }
  });

  // VIP Plan Editor (all 20 plans editable)
  router.get('/admin/plans', requireAdmin, async (_req, res) => {
    const plans = await readDb((db) => [...db.plans].sort((a, b) => a.tier - b.tier));
    res.json({ plans });
  });

  router.put('/admin/plans/:id', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const amount = roundMoney(Number(req.body?.amount));
      const dailyAds = Math.floor(Number(req.body?.dailyAds));
      const rewardPerAd = roundMoney(Number(req.body?.rewardPerAd));
      const durationDays = Math.floor(Number(req.body?.durationDays));
      const active = Boolean(req.body?.active);
      const description = String(req.body?.description ?? '').trim();

      if (name.length < 3 || name.length > 80) throw new Error('Enter a unique plan name (3–80 characters).');
      if (!Number.isFinite(amount) || amount < 300 || amount > 150000) {
        throw new Error('Plan amount must be between PKR 300 and PKR 150,000.');
      }
      if (!Number.isFinite(dailyAds) || dailyAds < 1 || dailyAds > 100) throw new Error('Daily ads must be 1–100.');
      if (!Number.isFinite(rewardPerAd) || rewardPerAd < 1) throw new Error('Reward per ad must be at least PKR 1.');
      if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 365) {
        throw new Error('Plan duration must be 1–365 days.');
      }

      const updated = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const plan = db.plans.find((p) => p.id === req.params.id);
        if (!plan) throw new Error('VIP plan not found.');

        const dupAmount = db.plans.some((p) => p.id !== plan.id && p.amount === amount);
        if (dupAmount) throw new Error(`Another VIP plan already uses amount PKR ${amount.toLocaleString()}.`);
        const dupName = db.plans.some((p) => p.id !== plan.id && p.name.toLowerCase() === name.toLowerCase());
        if (dupName) throw new Error('Another VIP plan already uses that name.');

        plan.name = name;
        plan.amount = amount;
        plan.dailyAds = dailyAds;
        plan.rewardPerAd = rewardPerAd;
        plan.durationDays = durationDays;
        plan.totalReturn = roundMoney(dailyAds * rewardPerAd * durationDays);
        plan.active = active;
        plan.description = description;
        plan.updatedAt = new Date().toISOString();

        addAuditLog(
          db,
          admin,
          'PLAN_UPDATED',
          'vip_plan',
          plan.id,
          `Updated ${plan.name}: PKR ${amount}, ${dailyAds} ads/day × PKR ${rewardPerAd}, ${durationDays} days, active=${active}.`,
          { amount, status: active ? 'active' : 'inactive' }
        );
        return plan;
      });
      res.json({ plan: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update VIP plan.' });
    }
  });

  // Ads Management
  router.get('/admin/ads', requireAdmin, async (_req, res) => {
    const data = await readDb((db) => ({
      campaigns: db.adCampaigns,
      recentCompletions: db.adCompletions
        .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))
        .slice(0, 100),
    }));
    res.json(data);
  });

  router.post('/admin/ads', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const title = String(req.body?.title ?? '').trim();
      const sponsorName = String(req.body?.sponsorName ?? '').trim();
      const description = String(req.body?.description ?? '').trim();
      const category = String(req.body?.category ?? 'General').trim();
      const durationSeconds = Math.floor(Number(req.body?.durationSeconds ?? 10));
      const rewardOverrideRaw = req.body?.rewardOverride;
      const rewardOverride =
        rewardOverrideRaw === null || rewardOverrideRaw === '' || rewardOverrideRaw === undefined
          ? null
          : roundMoney(Number(rewardOverrideRaw));
      const minPlanTier = Math.max(1, Math.min(20, Math.floor(Number(req.body?.minPlanTier ?? 1))));
      const maxPlanTier = Math.max(minPlanTier, Math.min(20, Math.floor(Number(req.body?.maxPlanTier ?? 20))));
      const active = req.body?.active !== false;
      const bannerTone = (['emerald', 'gold', 'jade', 'brass'].includes(req.body?.bannerTone)
        ? req.body.bannerTone
        : 'emerald') as 'emerald' | 'gold' | 'jade' | 'brass';

      if (title.length < 3) throw new Error('Enter an advertisement title.');
      if (sponsorName.length < 2) throw new Error('Enter a sponsor name.');
      if (durationSeconds < 5 || durationSeconds > 120) throw new Error('Duration must be 5–120 seconds.');

      const campaign = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const now = new Date().toISOString();
        const created = {
          id: generateId('ad'),
          title,
          sponsorName,
          description: description || `Sponsored campaign by ${sponsorName}.`,
          category,
          durationSeconds,
          rewardOverride,
          minPlanTier,
          maxPlanTier,
          active,
          bannerTone,
          createdAt: now,
          updatedAt: now,
        };
        db.adCampaigns.unshift(created);
        addAuditLog(db, admin, 'AD_CREATED', 'ad_campaign', created.id, `Created ad campaign "${title}" (${sponsorName}).`);
        return created;
      });
      res.status(201).json({ campaign });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create advertisement.' });
    }
  });

  router.put('/admin/ads/:id', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const updated = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const ad = db.adCampaigns.find((a) => a.id === req.params.id);
        if (!ad) throw new Error('Advertisement not found.');
        if (typeof req.body?.title === 'string' && req.body.title.trim()) ad.title = req.body.title.trim();
        if (typeof req.body?.sponsorName === 'string' && req.body.sponsorName.trim()) ad.sponsorName = req.body.sponsorName.trim();
        if (typeof req.body?.description === 'string') ad.description = req.body.description.trim();
        if (typeof req.body?.category === 'string') ad.category = req.body.category.trim();
        if (req.body?.durationSeconds !== undefined) {
          ad.durationSeconds = Math.max(5, Math.min(120, Math.floor(Number(req.body.durationSeconds))));
        }
        if (req.body?.rewardOverride !== undefined) {
          ad.rewardOverride =
            req.body.rewardOverride === null || req.body.rewardOverride === ''
              ? null
              : roundMoney(Number(req.body.rewardOverride));
        }
        if (req.body?.minPlanTier !== undefined) ad.minPlanTier = Math.max(1, Math.min(20, Math.floor(Number(req.body.minPlanTier))));
        if (req.body?.maxPlanTier !== undefined) ad.maxPlanTier = Math.max(ad.minPlanTier, Math.min(20, Math.floor(Number(req.body.maxPlanTier))));
        if (typeof req.body?.active === 'boolean') ad.active = req.body.active;
        ad.updatedAt = new Date().toISOString();

        addAuditLog(db, admin, 'AD_UPDATED', 'ad_campaign', ad.id, `Updated ad "${ad.title}", active=${ad.active}.`);
        return ad;
      });
      res.json({ campaign: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update advertisement.' });
    }
  });

  router.delete('/admin/ads/:id', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const idx = db.adCampaigns.findIndex((a) => a.id === req.params.id);
        if (idx === -1) throw new Error('Advertisement not found.');
        const removed = db.adCampaigns.splice(idx, 1)[0];
        addAuditLog(db, admin, 'AD_DELETED', 'ad_campaign', removed.id, `Deleted ad campaign "${removed.title}".`);
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete advertisement.' });
    }
  });

  // Verified Advertising Revenue Pool
  router.get('/admin/revenue', requireAdmin, async (_req, res) => {
    const data = await readDb((db) => ({
      balance: db.settings.adRevenuePoolBalance,
      totalDeposited: db.settings.totalRevenueDeposited,
      totalDisbursed: db.settings.totalRevenueDisbursed,
      enforceRevenuePoolCap: db.settings.enforceRevenuePoolCap,
      entries: db.revenueEntries.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
      pendingAdPayouts: roundMoney(
        db.adCompletions
          .filter((c) => c.payoutStatus === 'pending_revenue_pool')
          .reduce((s, c) => s + c.rewardAmount, 0)
      ),
    }));
    res.json(data);
  });

  router.post('/admin/revenue', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const sponsorName = String(req.body?.sponsorName ?? '').trim();
      const referenceId = String(req.body?.referenceId ?? '').trim();
      const amount = roundMoney(Number(req.body?.amount));
      const note = String(req.body?.note ?? '').trim();
      if (sponsorName.length < 2) throw new Error('Enter advertiser/sponsor name.');
      if (referenceId.length < 3) throw new Error('Enter verified invoice or payment reference.');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid positive revenue amount.');

      const result = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const entry = {
          id: generateId('rev'),
          sponsorName,
          referenceId,
          amount,
          note,
          recordedByAdminId: admin.adminId,
          createdAt: new Date().toISOString(),
        };
        db.revenueEntries.unshift(entry);
        db.settings.adRevenuePoolBalance = roundMoney(db.settings.adRevenuePoolBalance + amount);
        db.settings.totalRevenueDeposited = roundMoney(db.settings.totalRevenueDeposited + amount);

        // Automatically settle any previously pending_revenue_pool ad completions FIFO if pool allows
        let settledCount = 0;
        let settledAmount = 0;
        const pendingCompletions = db.adCompletions
          .filter((c) => c.payoutStatus === 'pending_revenue_pool')
          .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));

        for (const comp of pendingCompletions) {
          if (db.settings.adRevenuePoolBalance >= comp.rewardAmount) {
            const user = findUser(db, comp.userId);
            if (!user) continue;
            db.settings.adRevenuePoolBalance = roundMoney(db.settings.adRevenuePoolBalance - comp.rewardAmount);
            db.settings.totalRevenueDisbursed = roundMoney(db.settings.totalRevenueDisbursed + comp.rewardAmount);
            comp.payoutStatus = 'credited';
            user.walletBalance = roundMoney(user.walletBalance + comp.rewardAmount);
            user.totalAdRewards = roundMoney(user.totalAdRewards + comp.rewardAmount);
            const inv = db.investments.find((i) => i.id === comp.investmentId);
            if (inv) inv.totalEarned = roundMoney(inv.totalEarned + comp.rewardAmount);
            addWalletTx(db, {
              userId: user.userId,
              type: 'ad_reward',
              amount: comp.rewardAmount,
              direction: 'credit',
              balanceAfter: user.walletBalance,
              referenceId: comp.id,
              description: `Settled pending ad reward: ${comp.adTitle}`,
              status: 'credited',
              adminId: admin.adminId,
            });
            if (inv) {
              payDailyReferralCommission(db, user, inv, comp, admin.adminId);
            }
            settledCount += 1;
            settledAmount = roundMoney(settledAmount + comp.rewardAmount);
          }
        }

        addAuditLog(
          db,
          admin,
          'REVENUE_RECORDED',
          'revenue_pool',
          entry.id,
          `Logged verified ad revenue PKR ${amount} from ${sponsorName} (${referenceId}). Settled ${settledCount} pending rewards (PKR ${settledAmount}).`,
          { amount, status: 'verified' }
        );
        return { entry, balance: db.settings.adRevenuePoolBalance, settledCount, settledAmount };
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to record revenue.' });
    }
  });

  // Support Tickets (Admin)
  router.get('/admin/support/tickets', requireAdmin, async (_req, res) => {
    const data = await readDb((db) => {
      const tickets = [...db.supportTickets].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const messagesByTicket: Record<string, SupportMessage[]> = {};
      for (const t of tickets) {
        messagesByTicket[t.id] = db.supportMessages
          .filter((m) => m.ticketId === t.id)
          .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      }
      return { tickets, messagesByTicket, supportOnline: db.settings.supportOnline };
    });
    res.json(data);
  });

  router.post('/admin/support/tickets/:id/reply', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const message = String(req.body?.message ?? '').trim();
      const screenshotDataUrl = req.body?.screenshotDataUrl ? String(req.body.screenshotDataUrl) : '';
      if (!message && !screenshotDataUrl) throw new Error('Enter a reply or attach a screenshot.');
      const screenshotFile = screenshotDataUrl ? saveValidatedImageDataUrl(screenshotDataUrl) : null;

      const result = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const ticket = db.supportTickets.find((t) => t.id === req.params.id);
        if (!ticket) throw new Error('Support ticket not found.');

        const now = new Date().toISOString();
        ticket.updatedAt = now;
        ticket.unreadByAdmin = 0;
        ticket.unreadByUser += 1;
        if (ticket.status === 'open') ticket.status = 'in_progress';

        const created: SupportMessage = {
          id: generateId('msg'),
          ticketId: ticket.id,
          senderRole: 'admin',
          senderId: admin.adminId,
          senderName: `Support (${admin.fullName})`,
          message: message || 'Attached screenshot',
          screenshotFile,
          createdAt: now,
        };
        db.supportMessages.push(created);

        addNotification(
          db,
          ticket.userId,
          'Support Reply Received',
          `Support replied to ticket ${ticket.id}: ${message.slice(0, 80)}`,
          'info'
        );

        addAuditLog(db, admin, 'SUPPORT_REPLY', 'support_ticket', ticket.id, `Replied to ticket ${ticket.id}.`, {
          userId: ticket.userId,
          status: ticket.status,
        });
        return { ticket, message: created };
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to send reply.' });
    }
  });

  router.patch('/admin/support/tickets/:id/status', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const rawStatus = String(req.body?.status ?? 'open');
      const status: TicketStatus =
        rawStatus === 'resolved' ? 'resolved' : rawStatus === 'in_progress' ? 'in_progress' : 'open';
      const ticket = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const found = db.supportTickets.find((t) => t.id === req.params.id);
        if (!found) throw new Error('Ticket not found.');
        found.status = status;
        found.updatedAt = new Date().toISOString();
        found.unreadByAdmin = 0;
        found.resolvedAt = status === 'resolved' ? found.updatedAt : null;

        addAuditLog(db, admin, 'SUPPORT_STATUS', 'support_ticket', found.id, `Set ticket ${found.id} to ${status}.`, {
          userId: found.userId,
          status,
        });
        return found;
      });
      res.json({ ticket });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update ticket.' });
    }
  });

  // Settings & Support Online Status
  router.get('/admin/settings', requireAdmin, async (_req, res) => {
    const settings = await readDb((db) => db.settings);
    res.json({ settings });
  });

  router.put('/admin/settings', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const settings = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const s = db.settings;

        if (req.body?.referralCommissionRate !== undefined) {
          const r = Number(req.body.referralCommissionRate);
          if (!Number.isFinite(r) || r < 0 || r > 0.25) throw new Error('Referral commission must be 0%–25%.');
          s.referralCommissionRate = roundMoney(r);
        }
        if (req.body?.minDeposit !== undefined) {
          const val = roundMoney(Number(req.body.minDeposit));
          if (!Number.isFinite(val) || val < 300 || val > 150000) {
            throw new Error('Minimum deposit must be between PKR 300 and PKR 150,000.');
          }
          s.minDeposit = val;
        }
        if (req.body?.maxDeposit !== undefined) {
          const val = roundMoney(Number(req.body.maxDeposit));
          if (!Number.isFinite(val) || val < s.minDeposit || val > 150000) {
            throw new Error(`Maximum deposit must be between PKR ${s.minDeposit.toLocaleString()} and PKR 150,000.`);
          }
          s.maxDeposit = val;
        }
        if (req.body?.minWithdrawal !== undefined) {
          const val = roundMoney(Number(req.body.minWithdrawal));
          if (!Number.isFinite(val) || val < 20 || val > 10000) {
            throw new Error('Minimum withdrawal must be between PKR 20 and PKR 10,000.');
          }
          s.minWithdrawal = val;
        }
        if (req.body?.maxDailyWithdrawal !== undefined) {
          const val = roundMoney(Number(req.body.maxDailyWithdrawal));
          if (!Number.isFinite(val) || val < s.minWithdrawal || val > 10000) {
            throw new Error(`Maximum withdrawal must be between PKR ${s.minWithdrawal.toLocaleString()} and PKR 10,000.`);
          }
          s.maxDailyWithdrawal = val;
        }
        if (typeof req.body?.jazzCashAccountName === 'string') s.jazzCashAccountName = req.body.jazzCashAccountName.trim();
        if (typeof req.body?.jazzCashAccountNumber === 'string') s.jazzCashAccountNumber = req.body.jazzCashAccountNumber.trim();
        if (typeof req.body?.easypaisaAccountName === 'string') s.easypaisaAccountName = req.body.easypaisaAccountName.trim();
        if (typeof req.body?.easypaisaAccountNumber === 'string') s.easypaisaAccountNumber = req.body.easypaisaAccountNumber.trim();
        if (req.body?.removeJazzCashQr === true) s.jazzCashQrFile = null;
        if (req.body?.removeEasypaisaQr === true) s.easypaisaQrFile = null;
        if (typeof req.body?.jazzCashQrDataUrl === 'string' && req.body.jazzCashQrDataUrl.startsWith('data:image/')) {
          s.jazzCashQrFile = saveValidatedImageDataUrl(req.body.jazzCashQrDataUrl);
        }
        if (typeof req.body?.easypaisaQrDataUrl === 'string' && req.body.easypaisaQrDataUrl.startsWith('data:image/')) {
          s.easypaisaQrFile = saveValidatedImageDataUrl(req.body.easypaisaQrDataUrl);
        }
        if (typeof req.body?.supportOnline === 'boolean') s.supportOnline = req.body.supportOnline;
        if (typeof req.body?.supportStatusNote === 'string') s.supportStatusNote = req.body.supportStatusNote.trim().slice(0, 140);
        if (typeof req.body?.enforceRevenuePoolCap === 'boolean') s.enforceRevenuePoolCap = req.body.enforceRevenuePoolCap;
        s.updatedAt = new Date().toISOString();

        addAuditLog(
          db,
          admin,
          'SETTINGS_UPDATED',
          'settings',
          'platform',
          `Updated settings (supportOnline=${s.supportOnline}, referral=${Math.round(s.referralCommissionRate * 100)}%, poolCap=${s.enforceRevenuePoolCap}).`
        );
        return s;
      });
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save settings.' });
    }
  });

  // Admin Broadcast Notifications to All Registered Users
  router.get('/admin/broadcasts', requireAdmin, async (_req, res) => {
    const broadcasts = await readDb((db) =>
      [...db.broadcasts].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 100)
    );
    res.json({ broadcasts });
  });

  router.post('/admin/broadcast', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const title = String(req.body?.title ?? '').trim().slice(0, 100);
      const message = String(req.body?.message ?? '').trim().slice(0, 600);
      const rawKind = String(req.body?.kind ?? 'info');
      const kind: 'info' | 'success' | 'warning' | 'error' =
        rawKind === 'success' || rawKind === 'warning' || rawKind === 'error' ? rawKind : 'info';

      if (title.length < 2) throw new Error('Enter a broadcast title.');
      if (message.length < 2) throw new Error('Enter a broadcast message.');

      const broadcast = await withTransaction((db) => {
        const admin = findAdmin(db, req.authAdminId!)!;
        const recipients = db.users;
        for (const u of recipients) {
          addNotification(db, u.userId, title, message, kind);
        }
        const entry = {
          id: generateId('brd'),
          title,
          message,
          kind,
          recipientCount: recipients.length,
          sentByAdminId: admin.adminId,
          sentByAdminEmail: admin.email,
          createdAt: new Date().toISOString(),
        };
        db.broadcasts.unshift(entry);

        addAuditLog(
          db,
          admin,
          'BROADCAST_SENT',
          'broadcast',
          entry.id,
          `Sent broadcast "${title}" to ${recipients.length} registered users.`,
          { status: 'sent' }
        );
        return entry;
      });
      res.status(201).json({ broadcast });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to send broadcast.' });
    }
  });

  // Financial Reports & Audit Logs
  router.get('/admin/reports', requireAdmin, async (req: AuthedRequest, res) => {
    const range = typeof req.query.range === 'string' ? req.query.range : '30d';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const bounds = getRangeBounds(range, from, to);

    const report = await readDb((db) => {
      const transactions = db.transactions
        .filter((t) => inRange(t.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const auditLogs = db.auditLogs
        .filter((l) => inRange(l.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const referrals = db.referrals
        .filter((r) => inRange(r.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const deposits = db.deposits
        .filter((d) => inRange(d.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const withdrawals = db.withdrawals
        .filter((w) => inRange(w.createdAt, bounds))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      const approvedDepositsSum = roundMoney(deposits.filter((d) => d.status === 'approved').reduce((s, d) => s + d.amount, 0));
      const approvedWithdrawalsSum = roundMoney(withdrawals.filter((w) => w.status === 'approved').reduce((s, w) => s + w.amount, 0));
      const adRewardsSum = roundMoney(
        db.adCompletions
          .filter((a) => a.payoutStatus === 'credited' && inRange(a.completedAt, bounds))
          .reduce((s, a) => s + a.rewardAmount, 0)
      );
      const referralsSum = roundMoney(referrals.reduce((s, r) => s + r.commissionAmount, 0));

      return {
        summary: {
          approvedDepositsSum,
          approvedWithdrawalsSum,
          netCashflow: roundMoney(approvedDepositsSum - approvedWithdrawalsSum),
          adRewardsSum,
          referralsSum,
          transactionCount: transactions.length,
          auditLogCount: auditLogs.length,
        },
        transactions: transactions.slice(0, 300),
        auditLogs: auditLogs.slice(0, 300),
        referrals: referrals.slice(0, 200),
      };
    });
    res.json(report);
  });

  // Admin Real-time Alerts & Push Notifications
  router.get('/admin/alerts/poll', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const since = typeof req.query.since === 'string' ? req.query.since : undefined;
      const data = await readDb((db) => {
        const pendingDepositsCount = db.deposits.filter((d) => d.status === 'pending').length;
        const pendingWithdrawalsCount = db.withdrawals.filter((w) => w.status === 'pending').length;
        const openSupportCount = db.supportTickets.filter((t) => t.unreadByAdmin > 0 || t.status === 'open').length;
        return {
          alerts: getLiveAdminAlerts(since),
          pendingDepositsCount,
          pendingWithdrawalsCount,
          openSupportCount,
          settings: db.settings.adminAlertSettings ?? {
            webPushEnabled: true,
            soundEnabled: true,
            alertDeposits: true,
            alertWithdrawals: true,
            alertSupport: true,
            fcmTokens: [],
          },
          serverTime: new Date().toISOString(),
        };
      });
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to poll admin alerts.' });
    }
  });

  router.get('/admin/alerts/settings', requireAdmin, async (_req, res) => {
    const settings = await readDb((db) => db.settings.adminAlertSettings ?? {
      webPushEnabled: true,
      soundEnabled: true,
      alertDeposits: true,
      alertWithdrawals: true,
      alertSupport: true,
      fcmTokens: [],
    });
    res.json({ settings });
  });

  router.put('/admin/alerts/settings', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const updated = await withTransaction((db) => {
        if (!db.settings.adminAlertSettings) {
          db.settings.adminAlertSettings = {
            webPushEnabled: true,
            soundEnabled: true,
            alertDeposits: true,
            alertWithdrawals: true,
            alertSupport: true,
            fcmTokens: [],
          };
        }
        const s = db.settings.adminAlertSettings;
        if (typeof req.body?.webPushEnabled === 'boolean') s.webPushEnabled = req.body.webPushEnabled;
        if (typeof req.body?.soundEnabled === 'boolean') s.soundEnabled = req.body.soundEnabled;
        if (typeof req.body?.alertDeposits === 'boolean') s.alertDeposits = req.body.alertDeposits;
        if (typeof req.body?.alertWithdrawals === 'boolean') s.alertWithdrawals = req.body.alertWithdrawals;
        if (typeof req.body?.alertSupport === 'boolean') s.alertSupport = req.body.alertSupport;
        return s;
      });
      res.json({ settings: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update alert settings.' });
    }
  });

  router.post('/admin/alerts/fcm-token', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const token = String(req.body?.token ?? '').trim();
      if (!token || token.length < 8) {
        res.status(400).json({ error: 'Valid FCM/Push device token required.' });
        return;
      }
      await withTransaction((db) => {
        if (!db.settings.adminAlertSettings) {
          db.settings.adminAlertSettings = {
            webPushEnabled: true,
            soundEnabled: true,
            alertDeposits: true,
            alertWithdrawals: true,
            alertSupport: true,
            fcmTokens: [],
          };
        }
        const tokens = db.settings.adminAlertSettings.fcmTokens;
        if (!tokens.includes(token)) {
          tokens.push(token);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to register token.' });
    }
  });

  router.post('/admin/alerts/test', requireAdmin, async (_req, res) => {
    try {
      const alert = await withTransaction((db) => {
        return dispatchAdminAlert(db, {
          eventType: 'test_alert',
          title: 'Al Barakah Admin Test Alert',
          message: 'Web Push & in-app alerts are active! Real-time notifications are operating normally.',
          targetSection: 'settings',
          data: {
            userId: 'SYSTEM',
            userName: 'Platform Test',
          },
        });
      });
      res.json({ ok: true, alert });
    } catch {
      res.status(500).json({ error: 'Failed to send test alert.' });
    }
  });

  router.get('/admin/alerts/logs', requireAdmin, async (_req, res) => {
    const logs = await readDb((db) => db.adminAlertLogs.slice(0, 100));
    res.json({ logs });
  });

  return router;
}
