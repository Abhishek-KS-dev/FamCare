/**
 * Monthly Budget Management screen displaying spent vs. remaining KPI cards, budget target
 * configuration, a color-coded utilization progress bar, a 6-month trend bar chart, and a
 * category breakdown doughnut chart. Connects to `api.upsertBudget`.
 */
import { AlertTriangle, CheckCircle2, Wallet } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Bar, Doughnut } from 'react-chartjs-2';
import { api, type BudgetSummaryResponse } from '../services/api.ts';
import { formatCurrency } from '../utils/format.ts';

interface BudgetManagementSectionProps {
  activeFamilyId: string;
  month: string;
  budgetSummary: BudgetSummaryResponse | null;
  currency: string;
  onChangeMonth: (month: string) => void;
  onBudgetUpdated: () => Promise<void>;
}

// Cycling palette of theme colors mapped to spending categories in the Doughnut chart.
const DOUGHNUT_COLORS = ['#0f766e', '#10b981', '#d97706', '#0d9488', '#64748b', '#f59e0b', '#dc2626'];

/**
 * Renders the household monthly budget analytics view and budget-limit editor.
 * Depends on `budgetSummary` and selected `month` from `App.tsx`, and persists updates via
 * `api.upsertBudget` followed by `onBudgetUpdated`.
 *
 * @param props - Active family ID, selected YYYY-MM month, summary metrics, currency, and callbacks.
 * @returns JSX element for the Budget Management section.
 */
export function BudgetManagementSection({
  activeFamilyId,
  month,
  budgetSummary,
  currency,
  onChangeMonth,
  onBudgetUpdated,
}: BudgetManagementSectionProps) {
  const [limitInput, setLimitInput] = useState(
    budgetSummary?.budgetLimit !== null && budgetSummary?.budgetLimit !== undefined
      ? String(budgetSummary.budgetLimit)
      : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Keep the controlled budget input synchronized whenever the user switches months or reloads data.
  useEffect(() => {
    setLimitInput(
      budgetSummary?.budgetLimit !== null && budgetSummary?.budgetLimit !== undefined
        ? String(budgetSummary.budgetLimit)
        : ''
    );
  }, [budgetSummary?.budgetLimit, month]);

  /**
   * Validates the entered monthly spending cap and saves it to the backend via `api.upsertBudget`.
   *
   * @param e - Form submit event.
   * @returns Promise that resolves once the budget update and refresh complete.
   */
  const handleSaveBudget = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const val = Number(limitInput);
    if (!Number.isFinite(val) || val < 0) {
      setError('Enter a valid non-negative monthly food budget.');
      return;
    }

    setSaving(true);
    try {
      await api.upsertBudget({
        familyId: activeFamilyId,
        month,
        budgetLimit: val,
        currency,
      });
      await onBudgetUpdated();
      setNotice(`Saved monthly budget for ${month}: ${formatCurrency(val, currency)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update monthly budget.');
    } finally {
      setSaving(false);
    }
  };

  const spent = budgetSummary?.totalSpent ?? 0;
  const limit = budgetSummary?.budgetLimit ?? null;
  const remaining = budgetSummary?.remainingBudget ?? null;
  const pct = limit && limit > 0 ? Math.round((spent / limit) * 100) : null;
  const overBudget = remaining !== null && remaining < 0;
  // Trigger a soft warning state once household spending reaches 80% of the monthly cap.
  const approaching = pct !== null && pct >= 80 && !overBudget;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
            Household Expenditure · Analytics
          </p>
          <h1 className="section-title">Monthly Budget Management</h1>
          <p className="mt-1 text-sm text-[var(--color-surface-600)]">
            Set monthly household grocery limits, monitor remaining balances, and analyze spending by food category.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="budget-month" className="text-xs font-semibold text-[var(--color-surface-600)]">
            Month:
          </label>
          <input
            id="budget-month"
            type="month"
            value={month}
            onChange={(e) => onChangeMonth(e.target.value)}
            className="input py-2 px-3 font-mono tabular-nums text-sm w-auto"
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-5">
          <p className="text-xs font-semibold text-[var(--color-surface-500)]">Monthly Budget Limit ({month})</p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-[var(--color-surface-900)]">
            {limit !== null ? formatCurrency(limit, currency) : 'Not configured'}
          </p>
          <p className="mt-1 text-xs text-[var(--color-surface-500)]">Target household food allowance</p>
        </div>

        <div className="card p-5">
          <p className="text-xs font-semibold text-[var(--color-surface-500)]">Total Expenditure ({month})</p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-[var(--color-surface-900)]">
            {formatCurrency(spent, currency)}
          </p>
          <p className="mt-1 text-xs text-[var(--color-surface-600)] tabular-nums">
            {budgetSummary?.purchaseCount ?? 0} purchase(s) recorded
            {pct !== null ? ` · ${pct}% of budget used` : ''}
          </p>
        </div>

        <div className="card p-5">
          <p className="text-xs font-semibold text-[var(--color-surface-500)]">Remaining Balance</p>
          <p
            className={`mt-2 font-mono tabular-nums text-2xl font-bold ${
              overBudget
                ? 'text-[var(--color-danger-700)]'
                : approaching
                  ? 'text-[var(--color-warning-700)]'
                  : 'text-[var(--color-primary-700)]'
            }`}
          >
            {remaining !== null ? formatCurrency(remaining, currency) : 'Set limit'}
          </p>
          <p className="mt-1 text-xs flex items-center gap-1.5 text-[var(--color-surface-600)]">
            {overBudget ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--color-danger-700)]" />
                <span className="text-[var(--color-danger-700)] font-semibold">Over monthly limit</span>
              </>
            ) : approaching ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--color-warning-700)]" />
                <span className="text-[var(--color-warning-700)] font-semibold">Approaching monthly limit</span>
              </>
            ) : limit !== null ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-success-700)]" />
                <span>Within monthly budget</span>
              </>
            ) : (
              <span>No budget threshold set for {month}</span>
            )}
          </p>
        </div>
      </div>

      {/* Set Monthly Budget Form + Utilization Progress */}
      <div className="card p-6 space-y-4">
        <form onSubmit={(e) => void handleSaveBudget(e)} className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 max-w-xs">
            <label htmlFor="budget-limit-input" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Set Budget Limit for {month} ({currency})
            </label>
            <input
              id="budget-limit-input"
              type="number"
              step="any"
              min="0"
              required
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              placeholder="e.g. 600.00"
              className="input font-mono tabular-nums"
            />
          </div>
          <button type="submit" disabled={saving} className="btn-primary whitespace-nowrap">
            <Wallet className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Monthly Budget'}</span>
          </button>
        </form>

        {limit !== null && limit > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs text-[var(--color-surface-600)] font-mono tabular-nums">
              <span>Budget Utilization</span>
              <span className="font-semibold">{pct}%</span>
            </div>
            <div className="w-full h-3 bg-[var(--color-surface-100)] rounded-full overflow-hidden border border-[var(--color-surface-200)]">
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  overBudget
                    ? 'bg-[var(--color-danger-600)]'
                    : approaching
                      ? 'bg-[var(--color-warning-500)]'
                      : 'bg-[var(--color-primary-600)]'
                }`}
                style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
              />
            </div>
          </div>
        )}

        {error && <p className="text-xs text-[var(--color-danger-700)] font-medium">{error}</p>}
        {notice && <p className="text-xs text-[var(--color-success-700)] font-medium">{notice}</p>}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 card p-6 flex flex-col">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] mb-1">
            6-Month Spending vs Budget
          </h2>
          <p className="text-xs text-[var(--color-surface-500)] mb-4">
            Monthly comparison ending in {month}
          </p>
          <div className="h-64 flex-1">
            {budgetSummary && budgetSummary.monthlyTrend.length > 0 ? (
              <Bar
                data={{
                  labels: budgetSummary.monthlyTrend.map((m) => m.month),
                  datasets: [
                    {
                      label: 'Spent',
                      data: budgetSummary.monthlyTrend.map((m) => m.spent),
                      backgroundColor: '#0f766e',
                      borderRadius: 6,
                    },
                    {
                      label: 'Budget Limit',
                      data: budgetSummary.monthlyTrend.map((m) => m.budgetLimit ?? 0),
                      backgroundColor: '#dce6e0',
                      borderRadius: 6,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { position: 'bottom' } },
                  scales: {
                    y: { beginAtZero: true, grid: { color: '#edf3ef' } },
                    x: { grid: { display: false } },
                  },
                }}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-[var(--color-surface-500)]">
                No budget history available yet.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 card p-6 flex flex-col">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] mb-1">
            Expenditure by Category ({month})
          </h2>
          <p className="text-xs text-[var(--color-surface-500)] mb-4">
            Categorized from recorded purchase data
          </p>

          {budgetSummary && budgetSummary.categoryBreakdown.length > 0 ? (
            <div className="space-y-4 flex-1 flex flex-col justify-between">
              <div className="h-48">
                <Doughnut
                  data={{
                    labels: budgetSummary.categoryBreakdown.map((c) => c.category),
                    datasets: [
                      {
                        data: budgetSummary.categoryBreakdown.map((c) => c.amount),
                        backgroundColor: budgetSummary.categoryBreakdown.map(
                          (_, idx) => DOUGHNUT_COLORS[idx % DOUGHNUT_COLORS.length]
                        ),
                        borderWidth: 2,
                        borderColor: '#FFFFFF',
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
                    },
                  }}
                />
              </div>

              <div className="divide-y divide-[var(--color-surface-100)] pt-2 border-t border-[var(--color-surface-100)] text-xs">
                {budgetSummary.categoryBreakdown.map((c) => (
                  <div key={c.category} className="py-2 flex items-center justify-between">
                    <span className="text-[var(--color-surface-700)] truncate pr-3">{c.category}</span>
                    <span className="font-mono tabular-nums font-bold text-[var(--color-surface-900)]">
                      {formatCurrency(c.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center text-sm text-[var(--color-surface-500)] py-12">
              No categorized purchases recorded for {month} yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
