export type PaymentMethod = 'JazzCash' | 'Easypaisa';

export type DepositStatus = 'pending' | 'approved' | 'rejected';
export type WithdrawalStatus = 'pending' | 'approved' | 'rejected';
export type TicketStatus = 'open' | 'in_progress' | 'resolved';
export type UserStatus = 'active' | 'suspended';
export type DateFilterRange = 'today' | 'yesterday' | '7d' | '30d' | 'custom' | 'all';

export interface PayoutDetails {
  accountHolderName: string;
  paymentMethod: PaymentMethod;
  mobileAccountNumber: string;
  updatedAt: string;
}

export interface UserPublic {
  id: string;
  userId: string;
  fullName: string;
  mobileNumber: string;
  referralCode: string;
  referredByUserId: string | null;
  walletBalance: number;
  reservedBalance: number;
  totalInvestment: number;
  totalAdRewards: number;
  totalReferralCommission: number;
  totalWithdrawn: number;
  approvedWithdrawalCount?: number;
  withdrawalReferralUnlocked?: boolean;
  payoutDetails: PayoutDetails | null;
  status: UserStatus;
  createdAt: string;
}

export interface AdminPublic {
  id: string;
  adminId: string;
  fullName: string;
  email: string;
  role: 'super_admin' | 'admin';
  createdAt: string;
}

export interface VipPlan {
  id: string;
  tier: number;
  name: string;
  amount: number;
  dailyAds: number;
  rewardPerAd: number;
  durationDays: number;
  totalReturn?: number;
  active: boolean;
  description: string;
  updatedAt: string;
}

export interface InvestmentRecord {
  id: string;
  userId: string;
  planId: string;
  planTier: number;
  planName: string;
  amount: number;
  dailyAds: number;
  rewardPerAd: number;
  dailyReward: number;
  durationDays: number;
  totalProjectedReward: number;
  totalEarned: number;
  sourceDepositId: string | null;
  status: 'active' | 'expired';
  lastQuotaCompletedAt?: string | null;
  cycleResetAt?: string | null;
  startedAt: string;
  expiresAt: string;
}

export interface DepositRecord {
  id: string;
  userId: string;
  userName: string;
  planId: string;
  planName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  transactionId: string;
  screenshotFile: string | null;
  status: DepositStatus;
  adminNote: string | null;
  reviewedByAdminId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface WithdrawalRecord {
  id: string;
  userId: string;
  userName: string;
  amount: number;
  accountHolderName: string;
  paymentMethod: PaymentMethod;
  mobileAccountNumber: string;
  status: WithdrawalStatus;
  payoutReference: string | null;
  adminNote: string | null;
  reviewedByAdminId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export type TransactionType =
  | 'deposit_approved'
  | 'plan_purchase'
  | 'ad_reward'
  | 'referral_commission'
  | 'withdrawal_requested'
  | 'withdrawal_approved'
  | 'withdrawal_rejected_refund'
  | 'admin_adjustment';

export interface WalletTransaction {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  direction: 'credit' | 'debit';
  balanceAfter: number;
  referenceId: string;
  description: string;
  status: string;
  adminId: string | null;
  createdAt: string;
}

export interface AdCampaign {
  id: string;
  title: string;
  sponsorName: string;
  description: string;
  category: string;
  durationSeconds: number;
  rewardOverride: number | null;
  minPlanTier: number;
  maxPlanTier: number;
  active: boolean;
  bannerTone: 'emerald' | 'gold' | 'jade' | 'brass';
  createdAt: string;
  updatedAt: string;
}

export interface AdCompletionRecord {
  id: string;
  userId: string;
  investmentId: string;
  adId: string;
  slotIndex?: number;
  slotKey?: string;
  adTitle: string;
  dateKey: string;
  durationSeconds: number;
  rewardAmount: number;
  payoutStatus: 'credited' | 'pending_revenue_pool';
  completedAt: string;
}

export interface ReferralCommissionRecord {
  id: string;
  referrerUserId: string;
  referredUserId: string;
  referredUserName: string;
  investmentId: string;
  depositId: string | null;
  planName: string;
  planAmount: number;
  commissionType?: 'one_time' | 'daily_ad_reward';
  adCompletionId?: string | null;
  commissionRate: number;
  commissionAmount: number;
  createdAt: string;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  senderRole: 'user' | 'admin' | 'system';
  senderId: string;
  senderName: string;
  message: string;
  screenshotFile: string | null;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  subject: string;
  status: TicketStatus;
  unreadByAdmin: number;
  unreadByUser: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  createdAt: string;
}

export interface AdminAuditLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  userId: string | null;
  amount: number | null;
  status: string;
  details: string;
  createdAt: string;
}

export interface RevenuePoolEntry {
  id: string;
  sponsorName: string;
  referenceId: string;
  amount: number;
  note: string;
  recordedByAdminId: string;
  createdAt: string;
}

export interface BroadcastRecord {
  id: string;
  title: string;
  message: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  recipientCount: number;
  sentByAdminId: string;
  sentByAdminEmail: string;
  createdAt: string;
}

export interface AdminAlertSettings {
  webPushEnabled: boolean;
  soundEnabled: boolean;
  alertDeposits: boolean;
  alertWithdrawals: boolean;
  alertSupport: boolean;
  fcmTokens: string[];
}

export interface AdminAlertLogEntry {
  id: string;
  eventType: 'deposit_request' | 'withdrawal_request' | 'support_message' | 'test_alert';
  channel: 'FCM_Web_Push' | 'In_App';
  title: string;
  message: string;
  targetSection: 'deposits' | 'withdrawals' | 'support' | 'settings';
  status: 'delivered' | 'failed' | 'queued';
  errorDetails?: string | null;
  createdAt: string;
}

export interface RealtimeAdminAlert {
  id: string;
  eventType: 'deposit_request' | 'withdrawal_request' | 'support_message' | 'test_alert';
  title: string;
  message: string;
  targetSection: 'deposits' | 'withdrawals' | 'support';
  data: {
    userId: string;
    userName: string;
    amount?: number;
    method?: string;
    preview?: string;
  };
  timestamp: string;
}

export interface PlatformSettings {
  referralCommissionRate: number;
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal: number;
  maxDailyWithdrawal: number;
  jazzCashAccountName: string;
  jazzCashAccountNumber: string;
  jazzCashQrFile: string | null;
  easypaisaAccountName: string;
  easypaisaAccountNumber: string;
  easypaisaQrFile: string | null;
  supportOnline: boolean;
  supportStatusNote: string;
  enforceRevenuePoolCap: boolean;
  adRevenuePoolBalance: number;
  totalRevenueDeposited: number;
  totalRevenueDisbursed: number;
  adminAlertSettings?: AdminAlertSettings;
  updatedAt: string;
}

export interface PublicConfig {
  platformName: string;
  referralCommissionRate: number;
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal: number;
  maxDailyWithdrawal: number;
  paymentAccounts: {
    JazzCash: { accountName: string; accountNumber: string; qrUrl: string | null };
    Easypaisa: { accountName: string; accountNumber: string; qrUrl: string | null };
  };
  supportOnline: boolean;
  supportStatusNote: string;
  enforceRevenuePoolCap: boolean;
  adRevenuePoolBalance: number;
  adminBootstrapRequired: boolean;
}

export interface UserDashboardPayload {
  user: UserPublic;
  activeInvestments: InvestmentRecord[];
  investmentHistory: InvestmentRecord[];
  dailyAdStats: {
    dateKey: string;
    dailyLimit: number;
    completedToday: number;
    remainingToday: number;
    earnedToday: number;
    pendingPoolToday: number;
  };
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  referrals: ReferralCommissionRecord[];
  referredUsers: Array<{ userId: string; fullName: string; mobileNumber: string; createdAt: string; totalInvestment: number }>;
  referralCount: number;
  transactions: WalletTransaction[];
  notifications: NotificationRecord[];
  unreadNotifications: number;
  withdrawnToday: number;
  remainingDailyWithdrawal: number;
  withdrawalCooldown: {
    hasPending: boolean;
    pendingAmount: number;
    lastApprovedAt: string | null;
    nextAvailableAt: string | null;
    unlockTimeMs: number | null;
  };
  withdrawalGate: {
    completedWithdrawals: number;
    freeLimit: number;
    referralRequired: boolean;
    referralUnlocked: boolean;
    unlockedByUserId: string | null;
    unlockedByUserName: string | null;
    canWithdrawByReferralRule: boolean;
  };
}

export interface AdminOverviewPayload {
  metrics: {
    totalRegisteredUsers: number;
    todayNewUsers: number;
    totalActiveVipMembers: number;
    totalInvestments: number;
    todayInvestments: number;
    totalDeposits: number;
    pendingDeposits: number;
    approvedDeposits: number;
    totalWithdrawals: number;
    pendingWithdrawals: number;
    approvedWithdrawals: number;
    totalReferralCommissions: number;
    totalAdRewards: number;
    pendingPoolAdRewards: number;
    totalSupportTickets: number;
    openSupportTickets: number;
  };
  revenuePool: {
    balance: number;
    totalDeposited: number;
    totalDisbursed: number;
    enforceCap: boolean;
  };
  dailySeries: Array<{
    date: string;
    deposits: number;
    withdrawals: number;
    adRewards: number;
    referrals: number;
  }>;
}

export interface AdminUserProfilePayload {
  user: UserPublic;
  referrer: { userId: string; fullName: string; mobileNumber: string } | null;
  referredUsers: Array<{ userId: string; fullName: string; mobileNumber: string; createdAt: string }>;
  investments: InvestmentRecord[];
  activeInvestments: InvestmentRecord[];
  dailyAdActivity: AdCompletionRecord[];
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  transactions: WalletTransaction[];
  referralsEarned: ReferralCommissionRecord[];
  supportTickets: SupportTicket[];
  withdrawalGate: {
    completedWithdrawals: number;
    freeLimit: number;
    referralRequired: boolean;
    referralUnlocked: boolean;
    unlockedByUserId: string | null;
    unlockedByUserName: string | null;
  };
}
