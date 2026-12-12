/**
 * Color-coded family compatibility verdict banner displayed at the top of Food Analysis.
 * Rendered by `FoodAnalysisSection.tsx` to show Safe/Caution/Avoid rules and alternatives shortcuts.
 * Depends on `AgentAnalysisReport` types and `lucide-react` icons.
 */
import { AlertTriangle, ArrowRight, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AgentAnalysisReport } from '../../services/api.ts';
import type { NavSection } from '../OverviewSection.tsx';

interface CompatibilityVerdictCardProps {
  compat: AgentAnalysisReport['familyCompatibility'];
  alternativesCount: number | null;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders either the verdict card for the screened family member or a prompt to select one.
 *
 * @param props - Family compatibility output, optional alternatives count, and navigation handler.
 * @returns JSX element for the top verdict banner.
 */
export function CompatibilityVerdictCard({
  compat,
  alternativesCount,
  onNavigate,
}: CompatibilityVerdictCardProps) {
  if (!compat) {
    return (
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-surface-600)]">
        <span>
          No family member profile was selected for this analysis. Select a member to run allergy and dietary screening.
        </span>
        <button
          type="button"
          onClick={() => onNavigate('family')}
          className="font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer"
        >
          Select Family Profile
        </button>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border-2 p-6 space-y-4 shadow-card ${
        compat.status === 'CONFLICT'
          ? 'bg-[var(--color-danger-50)] border-[var(--color-danger-200)]'
          : compat.status === 'CAUTION_INCOMPLETE_DATA'
            ? 'bg-[var(--color-warning-50)] border-[var(--color-warning-200)]'
            : 'bg-[var(--color-success-50)] border-[var(--color-success-200)]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              compat.status === 'CONFLICT'
                ? 'bg-[var(--color-danger-100)] text-[var(--color-danger-700)]'
                : compat.status === 'CAUTION_INCOMPLETE_DATA'
                  ? 'bg-[var(--color-warning-100)] text-[var(--color-warning-700)]'
                  : 'bg-[var(--color-success-100)] text-[var(--color-success-700)]'
            }`}
          >
            {compat.status === 'CONFLICT' ? (
              <ShieldAlert className="w-6 h-6" />
            ) : compat.status === 'CAUTION_INCOMPLETE_DATA' ? (
              <AlertTriangle className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`badge uppercase tracking-wider text-[10px] font-bold ${
                  compat.status === 'CONFLICT'
                    ? 'badge-danger'
                    : compat.status === 'CAUTION_INCOMPLETE_DATA'
                      ? 'badge-warning'
                      : 'badge-success'
                }`}
              >
                {compat.status === 'CONFLICT'
                  ? 'Avoid · Conflict'
                  : compat.status === 'CAUTION_INCOMPLETE_DATA'
                    ? 'Caution · Verify Label'
                    : 'Safe · No Conflicts'}
              </span>
              <span className="text-xs font-medium text-[var(--color-surface-600)]">
                Screened for {compat.memberName}
              </span>
            </div>
            <h2
              className={`font-display text-lg font-bold mt-1 ${
                compat.status === 'CONFLICT'
                  ? 'text-[var(--color-danger-700)]'
                  : compat.status === 'CAUTION_INCOMPLETE_DATA'
                    ? 'text-[var(--color-warning-700)]'
                    : 'text-[var(--color-success-700)]'
              }`}
            >
              {compat.status === 'CONFLICT'
                ? `Not recommended`
                : compat.status === 'CAUTION_INCOMPLETE_DATA'
                  ? 'Incomplete Ingredients — Manual Packaging Check Required'
                  : `No Known Conflicts Found in Listed Ingredients for ${compat.memberName}`}
            </h2>
          </div>
        </div>

        {alternativesCount !== null && (
          <button
            type="button"
            onClick={() => onNavigate('alternatives')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--color-surface-900)] hover:bg-[var(--color-surface-800)] text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer shadow-xs"
          >
            <span>View {alternativesCount} Alternative(s)</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {compat.conflicts.length > 0 && (
        <div className="divide-y divide-[var(--color-danger-200)] bg-white/90 rounded-xl border border-[var(--color-danger-200)]">
          {compat.conflicts.map((c, idx) => (
            <div key={idx} className="p-3.5 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--color-danger-700)]">
                <span className="badge badge-danger text-[10px]">
                  {c.type.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                </span>
                <span> {c.ruleTriggered}</span>
              </div>
              <p className="mt-1 text-xs text-[var(--color-surface-800)]">{c.explanation}</p>
            </div>
          ))}
        </div>
      )}

      {compat.warnings.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-[var(--color-warning-700)] space-y-1">
          {compat.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <p className="text-xs text-[var(--color-surface-600)]">{compat.safetyNotice}</p>
    </div>
  );
}
