/**
 * Compact 2x2 (mobile/md) and 4-column (desktop lg+) KPI stat tiles:
 * Profiles, Spent this month (with optional MoM trend arrow), Budget left (progress ring +
 * icon/text status), and Purchases, plus a slim mobile budget progress bar below the grid.
 */
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Minus,
  ShieldAlert,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
} from '../../services/api.ts';
import { formatCurrency } from '../../utils/format.ts';
import {
  computeSpendTrend,
  getBudgetStatusMeta,
  type NavSection,
} from './helpers.ts';

interface OverviewStatsGridProps {
  members: FamilyMemberRecord[];
  purchasesCount: number;
  budgetSummary: BudgetSummaryResponse | null;
  latestReport: AgentAnalysisReport | null;
  currency: string;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the 4 tappable KPI tiles (Profiles, Spent this month, Budget left, Purchases).
 */
export function OverviewStatsGrid({
  members,
  purchasesCount,
  budgetSummary,
  latestReport,
  currency,
  onNavigate,
}: OverviewStatsGridProps) {
  const spent = budgetSummary?.totalSpent ?? 0;
  const limit = budgetSummary?.budgetLimit ?? null;
  const remaining = budgetSummary?.remainingBudget ?? null;
  const budgetMeta = getBudgetStatusMeta(budgetSummary);
  const spendTrend = computeSpendTrend(budgetSummary);

  const ringCircumference = 113.1;
  const ringOffset =
    budgetMeta.pct !== null
      ? ringCircumference - (budgetMeta.pct / 100) * ringCircumference
      : ringCircumference;

  const BudgetStatusIcon =
    budgetMeta.status === 'over'
      ? ShieldAlert
      : budgetMeta.status === 'near_limit'
        ? AlertTriangle
        : budgetMeta.status === 'on_track'
          ? CheckCircle2
          : Wallet;

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
        {/* 1. Profiles (Teal) */}
        <button
          type="button"
          onClick={() => onNavigate('family')}
          className="card-hover border-t-[3px] border-t-[var(--color-primary-500)] bg-gradient-to-b from-[var(--color-primary-50)]/65 via-white to-white p-3.5 sm:p-4 lg:p-5 text-left flex flex-col justify-between min-h-[44px] active:scale-[0.98] transition-all cursor-pointer group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-semibold text-[var(--color-surface-600)] truncate">
                Profiles
              </p>
              <p className="mt-1 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[var(--color-surface-900)]">
                {members.length}
              </p>
            </div>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--color-primary-100)]/80 text-[var(--color-primary-700)] flex items-center justify-center border border-[var(--color-primary-200)] shrink-0">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <p className="mt-2.5 pt-2 border-t border-[var(--color-primary-100)]/70 text-[11px] sm:text-xs font-medium text-[var(--color-primary-800)] truncate">
            {members.length > 0 ? `${members.length} household profile${members.length === 1 ? '' : 's'}` : 'Add profile'}
          </p>
        </button>

        {/* 2. Spent this month (Amber) */}
        <button
          type="button"
          onClick={() => onNavigate('budget')}
          className="card-hover border-t-[3px] border-t-[var(--color-accent-500)] bg-gradient-to-b from-[var(--color-accent-50)]/70 via-white to-white p-3.5 sm:p-4 lg:p-5 text-left flex flex-col justify-between min-h-[44px] active:scale-[0.98] transition-all cursor-pointer group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-semibold text-[var(--color-surface-600)] truncate">
                Spent this month
              </p>
              <p className="mt-1 font-mono tabular-nums text-xl sm:text-2xl lg:text-3xl font-bold text-[var(--color-surface-900)] truncate">
                {formatCurrency(spent, currency)}
              </p>
            </div>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--color-accent-100)]/80 text-[var(--color-accent-700)] flex items-center justify-center border border-[var(--color-accent-200)] shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5 pt-2 border-t border-[var(--color-accent-100)]/80 text-[11px] sm:text-xs font-medium text-[var(--color-accent-800)] truncate tabular-nums flex items-center gap-1">
            {spendTrend ? (
              <>
                {spendTrend.direction === 'up' ? (
                  <ArrowUpRight className="w-3.5 h-3.5 text-[var(--color-warning-700)] shrink-0" />
                ) : spendTrend.direction === 'down' ? (
                  <ArrowDownRight className="w-3.5 h-3.5 text-[var(--color-success-700)] shrink-0" />
                ) : (
                  <Minus className="w-3.5 h-3.5 text-[var(--color-surface-500)] shrink-0" />
                )}
                <span className="truncate">{spendTrend.label}</span>
              </>
            ) : (
              <span className="truncate">
                {budgetSummary?.purchaseCount ?? 0} purchase{(budgetSummary?.purchaseCount ?? 0) === 1 ? '' : 's'} this mo
              </span>
            )}
          </div>
        </button>

        {/* 3. Budget left (Semantic Green / Amber / Red) */}
        <button
          type="button"
          onClick={() => onNavigate('budget')}
          className={`card-hover border-t-[3px] p-3.5 sm:p-4 lg:p-5 text-left flex flex-col justify-between min-h-[44px] active:scale-[0.98] transition-all cursor-pointer group ${
            budgetMeta.status === 'over'
              ? 'border-t-[var(--color-danger-500)] bg-gradient-to-b from-[var(--color-danger-50)]/70 via-white to-white'
              : budgetMeta.status === 'near_limit'
                ? 'border-t-[var(--color-warning-500)] bg-gradient-to-b from-[var(--color-warning-50)]/70 via-white to-white'
                : 'border-t-[var(--color-success-600)] bg-gradient-to-b from-[var(--color-success-50)]/70 via-white to-white'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-semibold text-[var(--color-surface-500)] truncate">
                Budget left
              </p>
              <p
                className={`mt-1 font-mono tabular-nums text-xl sm:text-2xl lg:text-3xl font-bold truncate ${
                  budgetMeta.status === 'over'
                    ? 'text-[var(--color-danger-700)]'
                    : budgetMeta.status === 'near_limit'
                      ? 'text-[var(--color-warning-700)]'
                      : 'text-[var(--color-surface-900)]'
                }`}
              >
                {remaining !== null ? formatCurrency(remaining, currency) : 'Not set'}
              </p>
            </div>

            {budgetMeta.pct !== null ? (
              <div className="relative w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke="var(--color-surface-200)"
                    strokeWidth="4.5"
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke={
                      budgetMeta.status === 'over'
                        ? 'var(--color-danger-600)'
                        : budgetMeta.status === 'near_limit'
                          ? 'var(--color-warning-500)'
                          : 'var(--color-primary-600)'
                    }
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className="absolute text-[9px] sm:text-[10px] font-mono font-bold text-[var(--color-surface-800)] tabular-nums">
                  {budgetMeta.pct}%
                </span>
              </div>
            ) : (
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--color-surface-100)] text-[var(--color-surface-600)] flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
            )}
          </div>

          <div
            className={`mt-2.5 pt-2 border-t border-[var(--color-surface-100)] text-[11px] sm:text-xs font-medium flex items-center gap-1 truncate ${
              budgetMeta.status === 'over'
                ? 'text-[var(--color-danger-700)]'
                : budgetMeta.status === 'near_limit'
                  ? 'text-[var(--color-warning-700)]'
                  : budgetMeta.status === 'on_track'
                    ? 'text-[var(--color-success-700)]'
                    : 'text-[var(--color-surface-500)]'
            }`}
          >
            <BudgetStatusIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{budgetMeta.label}</span>
          </div>
        </button>

        {/* 4. Purchases (Violet) */}
        <button
          type="button"
          onClick={() => onNavigate('purchases')}
          className="card-hover border-t-[3px] border-t-[var(--color-violet-600)] bg-gradient-to-b from-[var(--color-violet-50)]/70 via-white to-white p-3.5 sm:p-4 lg:p-5 text-left flex flex-col justify-between min-h-[44px] active:scale-[0.98] transition-all cursor-pointer group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-semibold text-[var(--color-surface-600)] truncate">
                Purchases
              </p>
              <p className="mt-1 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[var(--color-surface-900)]">
                {purchasesCount}
              </p>
            </div>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--color-violet-100)]/80 text-[var(--color-violet-700)] flex items-center justify-center border border-[var(--color-violet-200)] shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <p className="mt-2.5 pt-2 border-t border-[var(--color-violet-100)]/80 text-[11px] sm:text-xs font-medium text-[var(--color-violet-700)] truncate">
            {latestReport?.product ? `Last: ${latestReport.product.name}` : 'No scans yet'}
          </p>
        </button>
      </div>

      {/* Slim combined budget progress bar on mobile/tablet */}
      {limit !== null && limit > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('budget')}
          className="lg:hidden w-full card px-3.5 py-2.5 text-left space-y-1.5 active:scale-[0.99] transition-transform cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-semibold text-[var(--color-surface-800)]">
              {formatCurrency(spent, currency)} of {formatCurrency(limit, currency)}
            </span>
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                budgetMeta.status === 'over'
                  ? 'text-[var(--color-danger-700)]'
                  : budgetMeta.status === 'near_limit'
                    ? 'text-[var(--color-warning-700)]'
                    : 'text-[var(--color-primary-700)]'
              }`}
            >
              <BudgetStatusIcon className="w-3 h-3 shrink-0" />
              <span>{budgetMeta.pct}% used · {budgetMeta.label}</span>
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--color-surface-200)] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                budgetMeta.status === 'over'
                  ? 'bg-[var(--color-danger-600)]'
                  : budgetMeta.status === 'near_limit'
                    ? 'bg-[var(--color-warning-500)]'
                    : 'bg-[var(--color-primary-600)]'
              }`}
              style={{ width: `${budgetMeta.pct ?? 0}%` }}
            />
          </div>
        </button>
      )}
    </div>
  );
}
