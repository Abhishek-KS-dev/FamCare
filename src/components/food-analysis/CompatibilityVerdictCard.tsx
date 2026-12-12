/**
 * Color-coded family compatibility verdict banner displayed at the top of Food Analysis.
 * Rendered by `FoodAnalysisSection.tsx` to show Safe/Caution/Avoid rules, multi-member
 * screening breakdown ("Family screening"), and alternatives shortcuts.
 */
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AgentAnalysisReport,
  FamilyCompatibilityResult,
  GroupCompatibilitySummary,
} from '../../services/api.ts';
import type { NavSection } from '../OverviewSection.tsx';

interface CompatibilityVerdictCardProps {
  compat: AgentAnalysisReport['familyCompatibility'];
  memberCompatibility?: FamilyCompatibilityResult[];
  groupSummary?: GroupCompatibilitySummary | null;
  alternativesCount: number | null;
  alternativesLoading?: boolean;
  onNavigate: (section: NavSection) => void;
}

const COLLAPSE_THRESHOLD = 4;

const STATUS_ORDER: Record<FamilyCompatibilityResult['status'], number> = {
  CONFLICT: 0,
  CAUTION_INCOMPLETE_DATA: 1,
  NO_KNOWN_CONFLICTS_FOUND: 2,
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Renders either the verdict card for the screened family member(s) or a prompt to select
 * at least one member.
 *
 * @param props - Family compatibility output, optional multi-member list/summary, alternatives count, and navigation handler.
 * @returns JSX element for the top verdict banner and Family screening breakdown.
 */
export function CompatibilityVerdictCard({
  compat,
  memberCompatibility = [],
  groupSummary = null,
  alternativesCount,
  alternativesLoading = false,
  onNavigate,
}: CompatibilityVerdictCardProps) {
  const [showAllMembers, setShowAllMembers] = useState(false);

  const sortedMembers = [...memberCompatibility].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
  );

  if (!compat && sortedMembers.length === 0) {
    return (
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-surface-600)]">
        <span className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--color-surface-400)] shrink-0" />
          <span>
            Select at least one member to screen this product against family allergies and dietary rules.
          </span>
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

  const effectiveCompat = compat ?? sortedMembers[0];
  const isMultiMember = (groupSummary?.totalMembers ?? sortedMembers.length) > 1;
  const totalMembers = groupSummary?.totalMembers ?? sortedMembers.length;
  const conflictCount =
    groupSummary?.conflictCount ??
    sortedMembers.filter((m) => m.status === 'CONFLICT').length;
  const cautionCount =
    groupSummary?.cautionCount ??
    sortedMembers.filter((m) => m.status === 'CAUTION_INCOMPLETE_DATA').length;

  const groupBannerText = (() => {
    if (!isMultiMember) return null;
    if (conflictCount > 0) {
      return `Conflicts for ${conflictCount} of ${totalMembers} members`;
    }
    if (cautionCount > 0) {
      return `Caution (incomplete ingredients) for ${cautionCount} of ${totalMembers} members`;
    }
    return `No known conflicts for all ${totalMembers} members`;
  })();

  const visibleMembers =
    showAllMembers || sortedMembers.length <= COLLAPSE_THRESHOLD
      ? sortedMembers
      : sortedMembers.slice(0, COLLAPSE_THRESHOLD);

  return (
    <div
      className={`rounded-2xl border-2 p-6 space-y-4 shadow-card ${
        effectiveCompat.status === 'CONFLICT'
          ? 'bg-[var(--color-danger-50)] border-[var(--color-danger-200)]'
          : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA'
            ? 'bg-[var(--color-warning-50)] border-[var(--color-warning-200)]'
            : 'bg-[var(--color-success-50)] border-[var(--color-success-200)]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              effectiveCompat.status === 'CONFLICT'
                ? 'bg-[var(--color-danger-100)] text-[var(--color-danger-700)]'
                : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA'
                  ? 'bg-[var(--color-warning-100)] text-[var(--color-warning-700)]'
                  : 'bg-[var(--color-success-100)] text-[var(--color-success-700)]'
            }`}
          >
            {effectiveCompat.status === 'CONFLICT' ? (
              <ShieldAlert className="w-6 h-6" />
            ) : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA' ? (
              <AlertTriangle className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`badge uppercase tracking-wider text-[10px] font-bold ${
                  effectiveCompat.status === 'CONFLICT'
                    ? 'badge-danger'
                    : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA'
                      ? 'badge-warning'
                      : 'badge-success'
                }`}
              >
                {effectiveCompat.status === 'CONFLICT'
                  ? 'Avoid · Conflict'
                  : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA'
                    ? 'Caution · Verify Label'
                    : 'Safe · No Conflicts'}
              </span>
              <span className="text-xs font-medium text-[var(--color-surface-600)]">
                {isMultiMember
                  ? `Screened for ${totalMembers} members`
                  : `Screened for ${effectiveCompat.memberName}`}
              </span>
            </div>
            <h2
              className={`font-display text-lg font-bold mt-1 ${
                effectiveCompat.status === 'CONFLICT'
                  ? 'text-[var(--color-danger-700)]'
                  : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA'
                    ? 'text-[var(--color-warning-700)]'
                    : 'text-[var(--color-success-700)]'
              }`}
            >
              {isMultiMember && groupBannerText
                ? groupBannerText
                : effectiveCompat.status === 'CONFLICT'
                  ? 'Not recommended'
                  : effectiveCompat.status === 'CAUTION_INCOMPLETE_DATA'
                    ? 'Incomplete Ingredients — Manual Packaging Check Required'
                    : `No Known Conflicts Found in Listed Ingredients for ${effectiveCompat.memberName}`}
            </h2>
          </div>
        </div>

        {(alternativesLoading ||
          alternativesCount !== null ||
          effectiveCompat.status === 'CONFLICT' ||
          conflictCount > 0) && (
          <button
            type="button"
            disabled={alternativesLoading}
            onClick={() => onNavigate('alternatives')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--color-surface-900)] hover:bg-[var(--color-surface-800)] disabled:opacity-60 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer shadow-xs"
          >
            <span>
              {alternativesLoading
                ? 'Searching...'
                : alternativesCount === null
                  ? 'Find Alternatives'
                  : alternativesCount === 0
                    ? 'None found'
                    : `View ${alternativesCount} Alternative(s)`}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Multi-member Family Screening Breakdown */}
      {sortedMembers.length > 0 && (
        <div className="bg-white/95 rounded-xl border border-[var(--color-surface-200)] overflow-hidden">
          <div className="px-4 py-2.5 bg-[var(--color-surface-50)] border-b border-[var(--color-surface-200)] flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--color-surface-900)] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[var(--color-primary-700)]" />
              <span>Family screening</span>
            </span>
            {groupBannerText && (
              <span className="text-[11px] font-semibold text-[var(--color-surface-600)]">
                {groupBannerText}
              </span>
            )}
          </div>

          <div className="divide-y divide-[var(--color-surface-100)]">
            {visibleMembers.map((m) => (
              <div key={m.memberId} className="p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 border ${
                        m.status === 'CONFLICT'
                          ? 'bg-[var(--color-danger-50)] text-[var(--color-danger-700)] border-[var(--color-danger-200)]'
                          : m.status === 'CAUTION_INCOMPLETE_DATA'
                            ? 'bg-[var(--color-warning-50)] text-[var(--color-warning-700)] border-[var(--color-warning-200)]'
                            : 'bg-[var(--color-success-50)] text-[var(--color-success-700)] border-[var(--color-success-200)]'
                      }`}
                    >
                      {getInitials(m.memberName)}
                    </span>
                    <span className="text-xs font-bold text-[var(--color-surface-900)] truncate">
                      {m.memberName}
                    </span>
                  </div>

                  {m.status === 'CONFLICT' ? (
                    <span className="badge badge-danger text-[10px]">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>{m.conflicts.length} Conflict(s)</span>
                    </span>
                  ) : m.status === 'CAUTION_INCOMPLETE_DATA' ? (
                    <span className="badge badge-warning text-[10px]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>Caution · Verify Label</span>
                    </span>
                  ) : (
                    <span className="badge badge-success text-[10px]">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>No Known Conflicts</span>
                    </span>
                  )}
                </div>

                {m.conflicts.length > 0 && (
                  <div className="pl-9 space-y-1.5">
                    {m.conflicts.map((c, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-[var(--color-danger-50)]/70 border border-[var(--color-danger-200)] text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--color-danger-700)]">
                          <span className="badge badge-danger text-[10px]">
                            {c.type.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                          </span>
                          <span>{c.ruleTriggered}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--color-surface-800)]">
                          {c.explanation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {m.warnings.length > 0 && (
                  <ul className="pl-14 list-disc text-[11px] text-[var(--color-warning-700)] space-y-0.5">
                    {m.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          {sortedMembers.length > COLLAPSE_THRESHOLD && (
            <div className="px-4 py-2 bg-[var(--color-surface-50)] border-t border-[var(--color-surface-200)]">
              <button
                type="button"
                onClick={() => setShowAllMembers((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary-700)] hover:underline cursor-pointer"
              >
                {showAllMembers ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Show fewer</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Show all ({sortedMembers.length})</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Legacy single-member fallback when memberCompatibility is absent */}
      {sortedMembers.length === 0 && effectiveCompat.conflicts.length > 0 && (
        <div className="divide-y divide-[var(--color-danger-200)] bg-white/90 rounded-xl border border-[var(--color-danger-200)]">
          {effectiveCompat.conflicts.map((c, idx) => (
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

      {sortedMembers.length === 0 && effectiveCompat.warnings.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-[var(--color-warning-700)] space-y-1">
          {effectiveCompat.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <p className="text-xs text-[var(--color-surface-600)]">{effectiveCompat.safetyNotice}</p>
    </div>
  );
}
