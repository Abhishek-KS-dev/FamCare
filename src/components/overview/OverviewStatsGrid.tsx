/**
 * Four clickable KPI summary cards (profiles count, monthly spend, remaining budget ring/bar, and purchases)
 * displayed below the hero banner on the Overview screen.
 * Rendered by `OverviewSection.tsx`; depends on `src/utils/format.ts` and API response types.
 */
import { ChevronRight, ShoppingBag, TrendingUp, Users, Wallet } from 'lucide-react';
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
} from '../../services/api.ts';
import { formatCurrency } from '../../utils/format.ts';
import type { NavSection } from './helpers.ts';

interface OverviewStatsGridProps {
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  purchasesCount: number;
  budgetSummary: BudgetSummaryResponse | null;
  latestReport: AgentAnalysisReport | null;
  currency: string;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the 4 clickable KPI cards (Profiles, Monthly Spend, Remaining Budget, Purchases).
 *
 * @param props - Household totals, budget summary, latest report, currency, and navigation callback.
 * @returns 4-column responsive stat cards grid.
 */
export function OverviewStatsGrid({
  members,
  selectedMember,
  purchasesCount,
  budgetSummary,
  latestReport,
  currency,
  onNavigate,
}: OverviewStatsGridProps) {
  const spent = budgetSummary?.totalSpent ?? 0;
  const limit = budgetSummary?.budgetLimit ?? null;
  const remaining = budgetSummary?.remainingBudget ?? null;
  const overBudget = remaining !== null && remaining < 0;
  const budgetPct = limit !== null && limit > 0 ? Math.min(Math.round((spent / limit) * 100), 100) : null;
  const approachingBudget = budgetPct !== null && budgetPct >= 80 && !overBudget;

  // SVG progress ring values (radius = 18, circumference = 2 * pi * 18 ~= 113.1)
  const ringCircumference = 113.1;
  const ringOffset =
    budgetPct !== null ? ringCircumference - (budgetPct / 100) * ringCircumference : ringCircumference;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <button
        type="button"
        onClick={() => onNavigate('family')}
        className="card-hover p-5 text-left flex flex-col justify-between cursor-pointer group"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--color-surface-500)]">Active Family Profiles</p>
            <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-[var(--color-surface-900)]">
              {members.length}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--color-primary-50)] text-[var(--color-primary-700)] flex items-center justify-center border border-[var(--color-primary-100)]">
            <Users className="w-5 h-5" />
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-[var(--color-surface-100)] flex items-center justify-between text-xs text-[var(--color-surface-600)]">
          <span className="truncate">
            {selectedMember ? `Screening: ${selectedMember.name}` : 'No member selected'}
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--color-surface-400)] group-hover:translate-x-0.5 transition-transform shrink-0" />
        </div>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('budget')}
        className="card-hover p-5 text-left flex flex-col justify-between cursor-pointer group"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--color-surface-500)]">
              Monthly Spend ({budgetSummary?.month ?? 'Current'})
            </p>
            <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-[var(--color-surface-900)]">
              {formatCurrency(spent, currency)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--color-accent-50)] text-[var(--color-accent-700)] flex items-center justify-center border border-[var(--color-accent-200)]">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-[var(--color-surface-100)] flex items-center justify-between text-xs text-[var(--color-surface-600)] tabular-nums">
          <span>{budgetSummary?.purchaseCount ?? 0} purchase(s) this month</span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--color-surface-400)] group-hover:translate-x-0.5 transition-transform shrink-0" />
        </div>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('budget')}
        className="card-hover p-5 text-left flex flex-col justify-between cursor-pointer group"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--color-surface-500)]">Remaining Budget</p>
            <p
              className={`mt-2 font-mono tabular-nums text-3xl font-bold truncate ${
                overBudget
                  ? 'text-[var(--color-danger-700)]'
                  : approachingBudget
                    ? 'text-[var(--color-warning-700)]'
                    : 'text-[var(--color-surface-900)]'
              }`}
            >
              {remaining !== null ? formatCurrency(remaining, currency) : 'Not set'}
            </p>
          </div>

          {budgetPct !== null ? (
            <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
              <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  stroke="var(--color-surface-200)"
                  strokeWidth="4"
                />
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  stroke={
                    overBudget
                      ? 'var(--color-danger-600)'
                      : approachingBudget
                        ? 'var(--color-warning-500)'
                        : 'var(--color-primary-600)'
                  }
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="absolute text-[10px] font-mono font-bold text-[var(--color-surface-800)] tabular-nums">
                {budgetPct}%
              </span>
            </div>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-[var(--color-surface-100)] text-[var(--color-surface-600)] flex items-center justify-center">
              <Wallet className="w-5 h-5" />
            </div>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-[var(--color-surface-100)] space-y-1.5 w-full">
          {limit !== null ? (
            <>
              <div className="flex items-center justify-between text-[11px] text-[var(--color-surface-600)] tabular-nums">
                <span>Limit: {formatCurrency(limit, currency)}</span>
                <span className={overBudget ? 'text-[var(--color-danger-700)] font-semibold' : ''}>
                  {overBudget ? 'Over budget' : `${budgetPct}% used`}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[var(--color-surface-200)] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    overBudget
                      ? 'bg-[var(--color-danger-600)]'
                      : approachingBudget
                        ? 'bg-[var(--color-warning-500)]'
                        : 'bg-[var(--color-primary-600)]'
                  }`}
                  style={{ width: `${budgetPct ?? 0}%` }}
                />
              </div>
            </>
          ) : (
            <span className="text-xs text-[var(--color-surface-500)]">Set a monthly limit in Budget</span>
          )}
        </div>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('purchases')}
        className="card-hover p-5 text-left flex flex-col justify-between cursor-pointer group"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--color-surface-500)]">Recorded Purchases</p>
            <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-[var(--color-surface-900)]">
              {purchasesCount}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--color-surface-100)] text-[var(--color-surface-700)] flex items-center justify-center border border-[var(--color-surface-200)]">
            <ShoppingBag className="w-5 h-5" />
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-[var(--color-surface-100)] flex items-center justify-between text-xs text-[var(--color-surface-600)]">
          <span className="truncate">
            {latestReport?.product ? `Last: ${latestReport.product.name}` : 'No analysis run yet'}
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--color-surface-400)] group-hover:translate-x-0.5 transition-transform shrink-0" />
        </div>
      </button>
    </div>
  );
}
