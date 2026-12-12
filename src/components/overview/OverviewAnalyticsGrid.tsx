/**
 * Row 3 of the Overview dashboard: lazy-loaded 6-month expenditure vs. budget chart (7 cols
 * on desktop lg+, shown only when >= 2 months of data exist) alongside the Latest Food
 * Intelligence Report card (5 cols on desktop lg+, collapsed into a slim row when empty).
 */
import {
  AlertTriangle,
  Scale,
  ScanBarcode,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { Suspense, lazy } from 'react';
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
} from '../../services/api.ts';
import type { NavSection } from './helpers.ts';

const LazyBar = lazy(() =>
  import('react-chartjs-2').then((mod) => ({ default: mod.Bar }))
);

interface OverviewAnalyticsGridProps {
  budgetSummary: BudgetSummaryResponse | null;
  latestReport: AgentAnalysisReport | null;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the 6-month Chart.js spending graph (>= 2 months only, lazy-loaded)
 * and the Latest Food Intelligence Report card (or slim empty-state row).
 */
export function OverviewAnalyticsGrid({
  budgetSummary,
  latestReport,
  onNavigate,
}: OverviewAnalyticsGridProps) {
  const trendLabels = budgetSummary?.monthlyTrend.map((m) => m.month) ?? [];
  const trendSpent = budgetSummary?.monthlyTrend.map((m) => m.spent) ?? [];
  const trendBudget = budgetSummary?.monthlyTrend.map((m) => m.budgetLimit ?? 0) ?? [];
  const hasEnoughTrendData = trendLabels.length >= 2;

  const lastIndex = Math.max(trendLabels.length - 1, 0);
  const chartData = {
    labels: trendLabels,
    datasets: [
      {
        label: 'Monthly Spent',
        data: trendSpent,
        backgroundColor: (ctx: {
          chart: { ctx: CanvasRenderingContext2D; chartArea?: { top: number; bottom: number } };
          dataIndex: number;
        }) => {
          const { chart, dataIndex } = ctx;
          const area = chart.chartArea;
          const isCurrent = dataIndex === lastIndex;
          if (!area) return isCurrent ? '#0f766e' : '#14b8a6';
          const grad = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
          if (isCurrent) {
            grad.addColorStop(0, '#047857');
            grad.addColorStop(1, '#14b8a6');
          } else {
            grad.addColorStop(0, '#0d9488');
            grad.addColorStop(1, '#99f6e4');
          }
          return grad;
        },
        hoverBackgroundColor: '#0f766e',
        borderRadius: 8,
      },
      {
        label: 'Budget Limit',
        data: trendBudget,
        backgroundColor: '#dde8e2',
        hoverBackgroundColor: '#c3d3ca',
        borderRadius: 8,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'bottom' as const,
        labels: {
          boxWidth: 8,
          boxHeight: 8,
          usePointStyle: true,
          pointStyle: 'circle' as const,
          color: '#2f4138',
          font: { size: 11, weight: 600 },
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: { color: '#e8f1ec' },
        ticks: { color: '#5c7569', font: { size: 11 } },
      },
      x: {
        grid: { display: false },
        ticks: { color: '#42584d', font: { size: 11, weight: 500 } },
      },
    },
  };

  const reportHasConflict =
    latestReport?.familyCompatibility?.status === 'CONFLICT' ||
    (latestReport?.groupSummary?.conflictCount ?? 0) > 0;
  const reportHasCaution =
    !reportHasConflict &&
    (latestReport?.familyCompatibility?.status === 'CAUTION_INCOMPLETE_DATA' ||
      (latestReport?.groupSummary?.cautionCount ?? 0) > 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 lg:gap-6 items-stretch">
      {/* 6-Month Expenditure vs Budget Chart (7 cols on lg+) */}
      <div className="lg:col-span-7 card border-t-[3px] border-t-[var(--color-primary-600)] overflow-hidden flex flex-col justify-between">
        <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 lg:px-6 bg-gradient-to-r from-[var(--color-primary-50)]/75 via-[var(--color-surface-50)]/50 to-transparent border-b border-[var(--color-surface-200)]/80 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-[var(--color-surface-900)] truncate">
              6-Month Expenditure vs Budget
            </h2>
            {hasEnoughTrendData && (
              <p className="text-[11px] sm:text-xs text-[var(--color-surface-600)] truncate">
                Latest month highlighted · aggregated from household purchases
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="min-h-[44px] sm:min-h-0 px-2 -mr-2 text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer inline-flex items-center"
          >
            Manage Budget
          </button>
        </div>

        <div className="p-3.5 sm:p-5 lg:p-6 flex-1 flex flex-col justify-center">
          {hasEnoughTrendData ? (
            <div className="h-40 lg:h-64 flex-1">
              <Suspense fallback={<div className="w-full h-full skeleton rounded-xl" />}>
                <LazyBar data={chartData} options={chartOptions} />
              </Suspense>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 px-3.5 py-3.5 rounded-xl bg-[var(--color-primary-50)]/50 border border-[var(--color-primary-100)] text-xs text-[var(--color-surface-700)]">
              <Wallet className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" strokeWidth={1.75} />
              <span>
                Record at least 2 months of purchases or budgets to view spending trends.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Latest Food Intelligence Report (5 cols on lg+) */}
      <div
        className={`lg:col-span-5 card border-t-[3px] flex flex-col justify-center ${
          latestReport && latestReport.product
            ? 'border-t-[var(--color-primary-500)] p-3.5 sm:p-5 lg:p-6'
            : 'border-t-[var(--color-accent-500)] bg-gradient-to-br from-[var(--color-primary-50)]/80 via-white to-[var(--color-accent-50)]/50 p-4 sm:p-5 lg:p-6'
        }`}
      >
        {latestReport && latestReport.product ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-[var(--color-surface-900)] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
                <span>Latest Food Intelligence Report</span>
              </h2>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] space-y-2">
              <p className="text-sm font-semibold text-[var(--color-surface-900)] truncate">
                {latestReport.product.name}
                {latestReport.product.brand && (
                  <span className="font-normal text-[var(--color-surface-500)]">
                    {' '}
                    · {latestReport.product.brand}
                  </span>
                )}
              </p>

              {(latestReport.groupSummary || latestReport.familyCompatibility) && (
                <p
                  className={`text-xs font-medium flex items-center gap-1.5 ${
                    reportHasConflict
                      ? 'text-[var(--color-danger-700)]'
                      : reportHasCaution
                        ? 'text-[var(--color-warning-700)]'
                        : 'text-[var(--color-success-700)]'
                  }`}
                >
                  {reportHasConflict || reportHasCaution ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {latestReport.groupSummary && latestReport.groupSummary.totalMembers > 1
                      ? reportHasConflict
                        ? `Conflicts for ${latestReport.groupSummary.conflictCount} of ${latestReport.groupSummary.totalMembers} members`
                        : reportHasCaution
                          ? `Incomplete ingredients — verify packaging (${latestReport.groupSummary.totalMembers} members)`
                          : `No known conflicts for ${latestReport.groupSummary.totalMembers} members`
                      : latestReport.familyCompatibility?.status === 'CONFLICT'
                        ? `${latestReport.familyCompatibility.conflicts.length} conflict(s) for ${latestReport.familyCompatibility.memberName}`
                        : latestReport.familyCompatibility?.status === 'CAUTION_INCOMPLETE_DATA'
                          ? `Incomplete ingredients — verify packaging for ${latestReport.familyCompatibility.memberName}`
                          : `No known conflicts for ${latestReport.familyCompatibility?.memberName}`}
                  </span>
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('analysis')}
                  className="min-h-[36px] text-xs font-semibold text-[var(--color-primary-700)] hover:underline cursor-pointer"
                >
                  Open Full Report &rarr;
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('compare')}
                  className="min-h-[36px] text-xs font-medium text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>Compare</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Engaging Tinted Empty State with Inline Brand SVG Illustration */
          <div className="flex flex-col sm:flex-row lg:flex-col items-center sm:items-center lg:items-center text-center gap-3.5 py-1">
            <svg
              width="56"
              height="56"
              viewBox="0 0 56 56"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <circle cx="28" cy="28" r="26" fill="#ccfbf1" stroke="#99f6e4" strokeWidth="1.5" />
              <circle cx="28" cy="28" r="18" fill="#ffffff" stroke="#5eead4" strokeWidth="1.5" />
              <path
                d="M28 17L36 20.5V26.8C36 31.8 32.6 36.3 28 37.8C23.4 36.3 20 31.8 20 26.8V20.5L28 17Z"
                fill="#ecfdf5"
                stroke="#0f766e"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path
                d="M24.8 27.3L27.1 29.6L31.5 25.2"
                stroke="#059669"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="space-y-1">
              <p className="text-sm font-bold text-[var(--color-surface-900)]">
                Latest Food Intelligence Report
              </p>
              <p className="text-xs text-[var(--color-surface-600)] max-w-xs">
                Scan a product to see allergy and nutrition checks
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="btn-primary text-xs py-2 px-4 min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0"
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              <span>Analyze a product</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
