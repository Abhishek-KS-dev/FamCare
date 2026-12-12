/**
 * Compact multi-member Screening card displayed in Row 1 of the Overview bento grid
 * (4 columns on desktop `lg+`, full width on mobile/tablet). Shows ALL selected members
 * as avatar chips with allergy/restriction counts and a "Manage" link.
 */
import { ShieldAlert, Users } from 'lucide-react';
import type { FamilyMemberRecord } from '../../services/api.ts';
import { getInitials, type NavSection } from './helpers.ts';

interface ScreeningSummaryCardProps {
  members: FamilyMemberRecord[];
  selectedMembers: FamilyMemberRecord[];
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the compact Screening card reflecting all currently selected family members.
 */
export function ScreeningSummaryCard({
  members,
  selectedMembers,
  onNavigate,
}: ScreeningSummaryCardProps) {
  const safeSelected = Array.isArray(selectedMembers) ? selectedMembers : [];

  return (
    <div className="card border-t-[3px] border-t-[var(--color-primary-500)] overflow-hidden flex flex-col justify-between h-full">
      <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 bg-gradient-to-r from-[var(--color-primary-50)]/85 via-[var(--color-surface-50)]/60 to-transparent border-b border-[var(--color-surface-200)]/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-white text-[var(--color-primary-700)] border border-[var(--color-primary-200)] shadow-xs flex items-center justify-center shrink-0">
            <Users className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-[var(--color-surface-900)] truncate">
              Screening
            </h2>
            <p className="text-[11px] text-[var(--color-surface-600)] truncate">
              {safeSelected.length === 0
                ? 'General nutrition only'
                : `${safeSelected.length} of ${members.length || safeSelected.length} active`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('family')}
          className="min-h-[44px] sm:min-h-0 px-2 -mr-2 text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer inline-flex items-center"
        >
          Manage
        </button>
      </div>

      <div className="p-3.5 sm:p-5 flex-1 flex flex-col justify-center">

      {safeSelected.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {safeSelected.map((m) => {
            const allergyCount = m.allergies.length;
            const ruleCount = m.dietaryRestrictions.length + m.foodsToAvoid.length;
            return (
              <div
                key={m.id}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] text-xs min-w-0 max-w-full"
              >
                <span className="w-6 h-6 rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)] border border-[var(--color-primary-200)] text-[10px] font-bold flex items-center justify-center shrink-0">
                  {getInitials(m.name)}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--color-surface-900)] truncate leading-tight">
                    {m.name}
                  </p>
                  <p className="text-[10px] text-[var(--color-surface-500)] leading-tight tabular-nums">
                    {allergyCount > 0 ? `${allergyCount} allergy` : '0 allergies'} · {ruleCount} rule
                    {ruleCount === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-[var(--color-surface-50)] border border-dashed border-[var(--color-surface-300)] flex items-center justify-between gap-2 text-xs text-[var(--color-surface-600)]">
          <span className="flex items-center gap-1.5 min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 text-[var(--color-surface-400)] shrink-0" />
            <span className="truncate">
              {members.length === 0 ? 'No family profiles yet' : 'No member selected'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('family')}
            className="text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer"
          >
            {members.length === 0 ? 'Add' : 'Select'}
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
