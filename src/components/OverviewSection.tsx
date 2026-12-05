/**
 * Household overview dashboard screen showing a time-aware greeting, KPI stat cards,
 * budget progress ring/bar, quick workflow launchers, a 6-month Chart.js spending graph,
 * active screening profile summary, latest analysis highlight, and recent purchases table.
 * Receives household state from `src/App.tsx`.
 */
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  FileSearch,
  Scale,
  ScanBarcode,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
} from 'lucide-react';
import { Bar } from 'react-chartjs-2';
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
  PurchaseRecord,
} from '../services/api.ts';
import { formatCurrency, formatDateShort } from '../utils/format.ts';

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

interface OverviewSectionProps {
  familyName: string;
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  purchases: PurchaseRecord[];
  budgetSummary: BudgetSummaryResponse | null;
  latestReport: AgentAnalysisReport | null;
  currency: string;
  onNavigate: (section: NavSection) => void;
}

/**
 * Returns a time-of-day greeting (`Good morning`, `Good afternoon`, or `Good evening`).
 *
 * @returns Greeting prefix string based on the user's local hour.
 */
function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Extracts 1–2 uppercase initials from a person's display name for circular avatars.
 *
 * @param name - Full or first name string.
 * @returns Up to 2 uppercase initials (or `'?'` if blank).
 */
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Main Overview dashboard section showing household metrics, budget utilization ring/bar,
 * 6-month spending vs. budget chart, active family member summary, and recent activity.
 * Purely reads props passed down from `App.tsx` (`members`, `purchases`, `budgetSummary`, `latestReport`).
 *
 * @param props - Household metrics, selected member, latest report, currency, and `onNavigate` handler.
 * @returns JSX element for the Overview dashboard.
 */
export function OverviewSection({
  familyName,
  members,
  selectedMember,
  purchases,
  budgetSummary,
  latestReport,
  currency,
  onNavigate,
}: OverviewSectionProps) {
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
    <div className="space-y-7">
      {/* Friendly Hero Greeting Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f766e] via-[#0d9488] to-[#059669] p-6 sm:p-8 text-white shadow-card">
        <div className="absolute -right-12 -top-12 w-60 h-60 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="absolute -bottom-10 right-1/4 w-44 h-44 rounded-full bg-[var(--color-accent-400)]/15 blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold tracking-wide uppercase text-teal-50">
              <span>{familyName}</span>
              <span aria-hidden="true">·</span>
              <span>Household Workspace</span>
            </span>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight [text-wrap:balance]">
              {getGreeting()}, welcome to your family nutrition hub
            </h1>
            <p className="text-sm text-teal-50/90 leading-relaxed">
              {selectedMember ? (
                <>
                  Currently screening foods for{' '}
                  <span className="font-semibold text-white underline decoration-white/40 underline-offset-2">
                    {selectedMember.name}
                  </span>
                  {selectedMember.allergies.length > 0
                    ? ` (${selectedMember.allergies.length} allergy rule${selectedMember.allergies.length > 1 ? 's' : ''} active).`
                    : '.'}
                </>
              ) : (
                'Select a family member in the header to enable automatic allergy and dietary compatibility screening.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-teal-50 text-[#0f766e] text-sm font-semibold rounded-xl shadow-sm whitespace-nowrap cursor-pointer"
            >
              <ScanBarcode className="w-4 h-4" />
              <span>Scan Barcode</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('manual')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/15 hover:bg-white/25 text-white border border-white/25 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
            >
              <Utensils className="w-4 h-4" />
              <span>Log Food</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 KPI Stat Cards with Budget Progress Ring & Bar */}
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

            {/* Budget Progress Ring */}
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
                {purchases.length}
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

      {/* Product Identification Workflows */}
      <div className="card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)]">
              Capture Methods
            </p>
            <h2 className="font-display text-lg font-bold text-[var(--color-surface-900)]">
              Identify & Analyze a Food Product
            </h2>
            <p className="text-sm text-[var(--color-surface-600)] mt-0.5">
              Choose how to inspect an item. Every path routes through the central Food Intelligence Agent.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('scan')}
            className="text-left p-5 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-card transition-all cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-lg bg-[var(--color-primary-50)] text-[var(--color-primary-700)] border border-[var(--color-primary-100)] flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
              <ScanBarcode className="w-5 h-5" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center justify-between">
              <span>Barcode Scanner</span>
              <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all" />
            </p>
            <p className="mt-1.5 text-xs text-[var(--color-surface-600)] leading-relaxed">
              Scan a packaged product barcode with your camera or type the code to inspect verified Open Food Facts data.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('ocr')}
            className="text-left p-5 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-card transition-all cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-lg bg-[var(--color-accent-50)] text-[var(--color-accent-700)] border border-[var(--color-accent-200)] flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
              <FileSearch className="w-5 h-5" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center justify-between">
              <span>OCR Label Scanner</span>
              <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all" />
            </p>
            <p className="mt-1.5 text-xs text-[var(--color-surface-600)] leading-relaxed">
              Upload or photograph nutrition and ingredient panels, then review extracted fields before safety screening.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('manual')}
            className="text-left p-5 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-card transition-all cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-lg bg-[var(--color-success-50)] text-[var(--color-success-700)] border border-[var(--color-success-200)] flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
              <Utensils className="w-5 h-5" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center justify-between">
              <span>Manual & Quick Entry</span>
              <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all" />
            </p>
            <p className="mt-1.5 text-xs text-[var(--color-surface-600)] leading-relaxed">
              Log unpackaged staples, fresh produce, or natural-language phrases with IFCT 2017 nutritional lookups.
            </p>
          </button>
        </div>
      </div>

      {/* Analytics & Screening / Latest Report */}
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

      {/* Recent Activity / Purchases */}
      <div className="card overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--color-surface-200)] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">Recent Activity</h2>
            <p className="text-xs text-[var(--color-surface-500)]">Latest household food purchases logged</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer"
          >
            View All Purchases
          </button>
        </div>

        {purchases.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ShoppingBag className="w-8 h-8 text-[var(--color-surface-400)] mx-auto" strokeWidth={1.5} />
            <p className="text-sm font-medium text-[var(--color-surface-800)]">No recent purchases yet</p>
            <p className="text-xs text-[var(--color-surface-500)]">
              Analyze a product and save it to track household spending.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-surface-200)] text-xs font-semibold text-[var(--color-surface-600)]">
                  <th className="py-3 px-6">Product</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-6 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-surface-100)] text-sm">
                {purchases.slice(0, 5).map((p) => (
                  <tr key={p.id} className="transition-colors">
                    <td className="py-3.5 px-6 font-medium text-[var(--color-surface-900)]">
                      {p.productName}
                      {p.brand && (
                        <span className="font-normal text-[var(--color-surface-500)]"> · {p.brand}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="badge text-[11px] font-medium">{p.category}</span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--color-surface-600)]">
                      {p.familyMemberName || 'Household'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[var(--color-surface-600)]">
                      {p.quantity}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[var(--color-surface-900)]">
                      {formatCurrency(p.totalPrice, currency)}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums text-xs text-[var(--color-surface-500)]">
                      {formatDateShort(p.purchasedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
