/**
 * Nutritional Analysis card rendering per-100g traffic-light meters (Low / Mod / High) and a Chart.js
 * macronutrient bar chart when nutrient values are present.
 * Rendered by `FoodAnalysisSection.tsx`; depends on `react-chartjs-2`, `api.ts` types, and `./helpers.ts`.
 */
import { Bar } from 'react-chartjs-2';
import type { AgentAnalysisReport, ProductData } from '../../services/api.ts';
import { getTrafficLightPercent } from './helpers.ts';

interface NutrientTrafficLightsCardProps {
  product: ProductData;
  nutritionalAnalysis: AgentAnalysisReport['nutritionalAnalysis'];
  fullWidth?: boolean;
}

/**
 * Displays nutrient threshold concerns, traffic-light progress bars, and the macro Bar chart.
 *
 * @param props - Analyzed product nutriments, `nutritionalAnalysis` results, and optional `fullWidth` layout flag.
 * @returns JSX element for the nutritional analysis column.
 */
export function NutrientTrafficLightsCard({
  product,
  nutritionalAnalysis: nut,
  fullWidth = false,
}: NutrientTrafficLightsCardProps) {
  const macroLabels = ['Carbs', 'Sugars', 'Protein', 'Total Fat', 'Sat. Fat', 'Fiber'];
  const macroValues = [
    product.nutriments.carbohydrates ?? 0,
    product.nutriments.sugars ?? 0,
    product.nutriments.protein ?? 0,
    product.nutriments.fat ?? 0,
    product.nutriments.saturatedFat ?? 0,
    product.nutriments.fiber ?? 0,
  ];
  const hasMacroValues = [
    product.nutriments.carbohydrates,
    product.nutriments.sugars,
    product.nutriments.protein,
    product.nutriments.fat,
    product.nutriments.saturatedFat,
    product.nutriments.fiber,
  ].some((v) => v !== null);

  return (
    <div className={`${fullWidth ? 'lg:col-span-12' : 'lg:col-span-7'} card p-6 space-y-5`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            Nutritional Analysis (per 100g)
          </h2>
          <p className="text-xs text-[var(--color-surface-500)] mt-0.5">
            Traffic-light indicators evaluated against transparent UK/WHO thresholds.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-semibold">
          <span className="inline-flex items-center gap-1 text-[var(--color-success-700)]">
            <span className="w-2 h-2 rounded-full bg-[var(--color-success-500)]" /> Low
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--color-warning-700)]">
            <span className="w-2 h-2 rounded-full bg-[var(--color-warning-500)]" /> Mod
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--color-danger-700)]">
            <span className="w-2 h-2 rounded-full bg-[var(--color-danger-500)]" /> High
          </span>
        </div>
      </div>

      {nut && nut.concerns.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] space-y-1">
          <p className="text-xs font-semibold text-[var(--color-warning-800)]">Observations</p>
          <ul className="list-disc pl-5 text-xs text-[var(--color-warning-800)] space-y-0.5">
            {nut.concerns.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      {nut && (
        <div className="space-y-3">
          {nut.observations.map((obs) => {
            const pct = getTrafficLightPercent(obs);
            const isUnavailable = obs.level === 'unavailable' || obs.value === null;
            const barColor =
              obs.level === 'high'
                ? 'bg-[var(--color-danger-500)]'
                : obs.level === 'moderate'
                  ? 'bg-[var(--color-warning-500)]'
                  : obs.level === 'low'
                    ? 'bg-[var(--color-success-500)]'
                    : 'bg-[var(--color-surface-200)]';
            const chipClass =
              obs.level === 'high'
                ? 'badge-danger'
                : obs.level === 'moderate'
                  ? 'badge-warning'
                  : obs.level === 'low'
                    ? 'badge-success'
                    : '';

            return (
              <div
                key={obs.nutrient}
                className="p-3 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--color-surface-900)]">{obs.nutrient}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums font-semibold text-[var(--color-surface-900)]">
                      {obs.value !== null ? `${obs.value} ${obs.unit}` : 'Unavailable'}
                    </span>
                    <span className={`badge text-[10px] py-0 px-2 ${chipClass}`}>
                      {obs.level === 'unavailable'
                        ? 'Unavailable'
                        : obs.level.charAt(0).toUpperCase() + obs.level.slice(1)}
                    </span>
                  </div>
                </div>

                {/* Traffic-light meter */}
                <div className="w-full h-2 rounded-full bg-[var(--color-surface-200)] overflow-hidden">
                  {!isUnavailable && (
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.max(10, pct)}%` }}
                    />
                  )}
                </div>

                <p className="text-[11px] text-[var(--color-surface-600)]">{obs.observation}</p>
              </div>
            );
          })}
        </div>
      )}

      {hasMacroValues && (
        <div className="pt-4 border-t border-[var(--color-surface-200)]">
          <p className="text-xs font-semibold text-[var(--color-surface-600)] mb-3">
            Macronutrient Composition Chart (grams per 100g)
          </p>
          <div className="h-52">
            <Bar
              data={{
                labels: macroLabels,
                datasets: [
                  {
                    label: 'g per 100g',
                    data: macroValues,
                    backgroundColor: ['#0f766e', '#d97706', '#10b981', '#64748b', '#dc2626', '#0d9488'],
                    borderRadius: 6,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: { beginAtZero: true, grid: { color: '#edf3ef' } },
                  x: { grid: { display: false } },
                },
              }}
            />
          </div>
        </div>
      )}

      {nut && <p className="text-[11px] text-[var(--color-surface-500)]">{nut.disclaimer}</p>}
    </div>
  );
}
