/**
 * Shared navigation type (`NavSection`) and pure display/insight helper functions
 * used across the Overview dashboard components and `src/App.tsx`.
 * Contains no external runtime or API dependencies.
 */
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
  PurchaseRecord,
} from '../../services/api.ts';

export type NavSection =
  | 'overview'
  | 'scan'
  | 'ocr'
  | 'manual'
  | 'family'
  | 'analysis'
  | 'alternatives'
  | 'compare'
  | 'purchases'
  | 'budget'
  | 'settings';

export interface BudgetStatusMeta {
  status: 'unset' | 'on_track' | 'near_limit' | 'over';
  label: string;
  pct: number | null;
}

export interface SpendTrendMeta {
  direction: 'up' | 'down' | 'flat';
  diffPct: number;
  label: string;
}

/**
 * Returns a time-of-day greeting (`Good morning`, `Good afternoon`, or `Good evening`).
 */
export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Extracts 1–2 uppercase initials from a person's display name for circular avatars.
 */
export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Formats the one-line Overview screening status from the active multi-member selection:
 * `"No member selected"`, `"Screening: manu"`, `"Screening: manu +2"`, or `"Screening: all 3 members"`.
 */
export function formatOverviewScreeningLine(
  selectedMembers: Pick<FamilyMemberRecord, 'name'>[] | null | undefined,
  totalMembersCount: number
): string {
  const safeSelected = Array.isArray(selectedMembers) ? selectedMembers : [];
  if (safeSelected.length === 0) {
    return 'No member selected';
  }
  if (totalMembersCount > 1 && safeSelected.length === totalMembersCount) {
    return `Screening: all ${totalMembersCount} members`;
  }
  if (safeSelected.length === 1) {
    return `Screening: ${safeSelected[0].name}`;
  }
  return `Screening: ${safeSelected[0].name} +${safeSelected.length - 1}`;
}

/**
 * Generates one short, factual summary sentence from existing household data (no AI).
 * Returns `null` when there is nothing meaningful to show.
 */
export function buildOverviewInsightLine(params: {
  budgetSummary: BudgetSummaryResponse | null;
  purchases: PurchaseRecord[];
  latestReport: AgentAnalysisReport | null;
}): string | null {
  const { budgetSummary, purchases, latestReport } = params;
  const limit = budgetSummary?.budgetLimit ?? null;
  const spent = budgetSummary?.totalSpent ?? 0;

  if (limit !== null && limit > 0) {
    const pct = Math.round((spent / limit) * 100);
    if (pct > 100) {
      return `Monthly budget exceeded (${pct}% used).`;
    }
    return `${pct}% of your monthly budget used.`;
  }

  const monthPurchases = budgetSummary?.purchaseCount ?? purchases.length;
  if (monthPurchases > 0) {
    const noun = monthPurchases === 1 ? 'purchase' : 'purchases';
    if (latestReport?.product) {
      const hasConflict =
        latestReport.familyCompatibility?.status === 'CONFLICT' ||
        (latestReport.groupSummary?.conflictCount ?? 0) > 0;
      return hasConflict
        ? `${monthPurchases} ${noun} this month; latest product flagged.`
        : `${monthPurchases} ${noun} this month; no products flagged.`;
    }
    return `${monthPurchases} ${noun} logged this month.`;
  }

  if (latestReport?.product) {
    return `Latest scan: ${latestReport.product.name}.`;
  }

  return null;
}

/**
 * Computes budget utilization state with non-color-only label text.
 */
export function getBudgetStatusMeta(budgetSummary: BudgetSummaryResponse | null): BudgetStatusMeta {
  const limit = budgetSummary?.budgetLimit ?? null;
  const spent = budgetSummary?.totalSpent ?? 0;
  const remaining = budgetSummary?.remainingBudget ?? null;

  if (limit === null || limit <= 0) {
    return { status: 'unset', label: 'No limit set', pct: null };
  }

  const pct = Math.min(Math.round((spent / limit) * 100), 100);
  if (remaining !== null && remaining < 0) {
    return { status: 'over', label: 'Over budget', pct };
  }
  if (pct >= 80) {
    return { status: 'near_limit', label: 'Near limit', pct };
  }
  return { status: 'on_track', label: 'On track', pct };
}

/**
 * Computes month-over-month spending trend when at least 2 months of trend data exist.
 */
export function computeSpendTrend(budgetSummary: BudgetSummaryResponse | null): SpendTrendMeta | null {
  const trend = budgetSummary?.monthlyTrend;
  if (!Array.isArray(trend) || trend.length < 2) return null;

  const current = trend[trend.length - 1]?.spent ?? 0;
  const previous = trend[trend.length - 2]?.spent ?? 0;
  if (current === 0 && previous === 0) return null;
  if (previous <= 0) {
    return { direction: 'up', diffPct: 100, label: 'Up vs last mo' };
  }

  const diffPct = Math.round(((current - previous) / previous) * 100);
  if (Math.abs(diffPct) < 2) {
    return { direction: 'flat', diffPct: 0, label: 'Flat vs last mo' };
  }
  if (diffPct > 0) {
    return { direction: 'up', diffPct, label: `+${diffPct}% vs last mo` };
  }
  return { direction: 'down', diffPct: Math.abs(diffPct), label: `-${Math.abs(diffPct)}% vs last mo` };
}
