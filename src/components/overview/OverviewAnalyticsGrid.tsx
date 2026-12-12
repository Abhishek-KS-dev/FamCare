/**
 * Middle analytics row of the Overview dashboard pairing the 6-month expenditure vs. budget Bar chart
 * with the Active Screening Profile and Latest Food Intelligence Report summary cards.
 * Rendered by `OverviewSection.tsx`; depends on `react-chartjs-2` and `src/services/api.ts` types.
 */
import { AlertTriangle, Scale, ShieldCheck, Sparkles, Users, Wallet } from 'lucide-react';
import { Bar } from 'react-chartjs-2';
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
} from '../../services/api.ts';
import { getInitials, type NavSection } from './helpers.ts';

interface OverviewAnalyticsGridProps {
  budgetSummary: BudgetSummaryResponse | null;
  selectedMember: FamilyMemberRecord | null;
  latestReport: AgentAnalysisReport | null;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the 6-month Chart.js spending graph alongside active family profile and latest report details.
 *
 * @param props - Budget trend data, active screening member, latest analysis report, and navigation handler.
 * @returns Two-column analytics and screening panel JSX.
 */
export function OverviewAnalyticsGrid({
  budgetSummary,
  selectedMember,
  latestReport,
  onNavigate,
}: OverviewAnalyticsGridProps) {
  const trendLabels = budgetSummary?.monthlyTrend.map((m) => m.month) ?? [];
  const trendSpent = budgetSummary?.monthlyTrend.map((m) => m.spent) ?? [];
  const trendBudget = budgetSummary?.monthlyTrend.map((m) => m.budgetLimit ?? 0) ?? [];

  const chartData = {
    labels: trendLabels,
    datasets: [
      {
        label: 'Monthly Spent',
        data: trendSpent,
        backgroundColor: '#0f766e',
        hoverBackgroundColor: '#115e59',
        borderRadius: 6,
      },
      {
        label: 'Budget Limit',
        data: trendBudget,
        backgroundColor: '#dce6e0',
        hoverBackgroundColor: '#c3d3ca',
        borderRadius: 6,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'bottom' as const,
        labels: { boxWidth: 10, color: '#42584d', font: { size: 12, weight: 500 } },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: { color: '#edf3ef' },
        ticks: { color: '#5c7569', font: { size: 11 } },
      },
      x: {
        grid: { display: false },
        ticks: { color: '#5c7569', font: { size: 11 } },
      },
    },
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <div className="lg:col-span-7 card p-6 flex flex-col">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
              6-Month Expenditure vs Budget
            </h2>
            <p className="text-xs text-[var(--color-surface-500)]">
              Aggregated from your household purchase history
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="btn-ghost text-xs text-[var(--color-primary-700)] whitespace-nowrap"
          >
            Manage Budget
          </button>
        </div>
        <div className="h-64 flex-1">
          {trendLabels.length > 0 ? (
            <Bar data={chartData} options={chartOptions} />
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-sm text-[var(--color-surface-500)]">
              <Wallet className="w-8 h-8 text-[var(--color-surface-300)] mb-2" strokeWidth={1.5} />
              <p>Record purchases or set a monthly budget to see spending trends.</p>
            </div>
          )}
        </div>
      </div>

      {/* Active Family Screening & Latest Analysis */}
      <div className="lg:col-span-5 card p-6 flex flex-col justify-between gap-6">
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
              Active Screening Profile
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('family')}
              className="text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer"
            >
              Manage Profiles
            </button>
          </div>

          {selectedMember ? (
            <div className="p-4 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)] border border-[var(--color-primary-200)] font-bold text-sm flex items-center justify-center shrink-0">
                    {getInitials(selectedMember.name)}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[var(--color-surface-900)] truncate">
                      {selectedMember.name}
                    </p>
                    <p className="text-xs text-[var(--color-surface-500)]">
                      {selectedMember.age !== null ? `Age ${selectedMember.age}` : 'Household member'}
                    </p>
                  </div>
                </div>
                <span className="badge badge-primary">Active</span>
              </div>

              <div className="space-y-1.5 pt-2.5 border-t border-[var(--color-surface-200)] text-xs text-[var(--color-surface-600)]">
                <p>
                  <span className="font-semibold text-[var(--color-surface-800)]">Allergies:</span>{' '}
                  {selectedMember.allergies.length > 0 ? selectedMember.allergies.join(', ') : 'None listed'}
                </p>
                <p>
                  <span className="font-semibold text-[var(--color-surface-800)]">Dietary restrictions:</span>{' '}
                  {selectedMember.dietaryRestrictions.length > 0
                    ? selectedMember.dietaryRestrictions.join(', ')
                    : 'None listed'}
                </p>
                <p>
                  <span className="font-semibold text-[var(--color-surface-800)]">Preferences:</span>{' '}
                  {selectedMember.nutritionalPreferences.length > 0
                    ? selectedMember.nutritionalPreferences.join(', ')
                    : 'None listed'}
                </p>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-[var(--color-surface-50)] border border-dashed border-[var(--color-surface-300)] text-xs text-[var(--color-surface-600)] space-y-3 text-center">
              <Users className="w-7 h-7 text-[var(--color-surface-400)] mx-auto" strokeWidth={1.5} />
              <p>No family member profile created yet. Add allergies and preferences to enable automatic screening.</p>
              <button
                type="button"
                onClick={() => onNavigate('family')}
                className="btn-primary text-xs py-2 px-3.5"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Add First Family Member</span>
              </button>
            </div>
          )}
        </div>

        <div className="pt-5 border-t border-[var(--color-surface-200)]">
          <h3 className="font-display text-sm font-bold text-[var(--color-surface-900)] mb-2.5 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--color-primary-700)]" />
            <span>Latest Food Intelligence Report</span>
          </h3>
          {latestReport && latestReport.product ? (
            <div className="p-3.5 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] space-y-2">
              <p className="text-sm font-semibold text-[var(--color-surface-900)] truncate">
                {latestReport.product.name}
                {latestReport.product.brand && (
                  <span className="font-normal text-[var(--color-surface-500)]"> · {latestReport.product.brand}</span>
                )}
              </p>
              {latestReport.familyCompatibility && (
                <p
                  className={`text-xs font-medium flex items-center gap-1.5 ${
                    latestReport.familyCompatibility.status === 'CONFLICT'
                      ? 'text-[var(--color-danger-700)]'
                      : latestReport.familyCompatibility.status === 'CAUTION_INCOMPLETE_DATA'
                        ? 'text-[var(--color-warning-700)]'
                        : 'text-[var(--color-success-700)]'
                  }`}
                >
                  {latestReport.familyCompatibility.status === 'CONFLICT' ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {latestReport.familyCompatibility.status === 'CONFLICT'
                      ? `${latestReport.familyCompatibility.conflicts.length} conflict(s) for ${latestReport.familyCompatibility.memberName}`
                      : latestReport.familyCompatibility.status === 'CAUTION_INCOMPLETE_DATA'
                        ? `Incomplete ingredients — verify packaging for ${latestReport.familyCompatibility.memberName}`
                        : `No known conflicts for ${latestReport.familyCompatibility.memberName}`}
                  </span>
                </p>
              )}
              <div className="flex items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('analysis')}
                  className="text-xs font-semibold text-[var(--color-primary-700)] hover:underline cursor-pointer"
                >
                  Open Full Report →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('compare')}
                  className="text-xs font-medium text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>Compare Products</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--color-surface-500)]">
              Scan a barcode, run OCR on a label, or log a manual item to see the latest report here.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
