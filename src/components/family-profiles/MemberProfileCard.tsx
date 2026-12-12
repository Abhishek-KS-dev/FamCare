/**
 * Card displaying one family member's avatar, active screening toggle, edit/delete actions,
 * and saved allergies, dietary restrictions, avoided foods, and preferences.
 * Rendered by `FamilyProfilesSection.tsx`; depends on `FamilyMemberRecord` types and `./constants.ts`.
 */
import { Check, HeartPulse, Pencil, StickyNote, Trash2 } from 'lucide-react';
import type { FamilyMemberRecord, HealthConditionRecord } from '../../services/api.ts';
import { AVATAR_TONES, getInitials } from './constants.ts';

interface MemberProfileCardProps {
  member: FamilyMemberRecord;
  index: number;
  isSelected: boolean;
  conditionsCatalog?: HealthConditionRecord[];
  onToggleSelect: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
}

/**
 * Renders a single family member profile card inside the Members column.
 *
 * @param props - Member record, color index, selection state, conditions catalog, and action callbacks.
 * @returns JSX element for the family member card.
 */
export function MemberProfileCard({
  member: m,
  index,
  isSelected,
  conditionsCatalog = [],
  onToggleSelect,
  onEdit,
  onRequestDelete,
}: MemberProfileCardProps) {
  const avatarTone = AVATAR_TONES[index % AVATAR_TONES.length];
  const conditionNameMap = new Map(conditionsCatalog.map((c) => [c.id, c.name]));
  const memberConditions = Array.isArray(m.conditions) ? m.conditions : [];
  const memberNotes = typeof m.notes === 'string' ? m.notes.trim() : '';

  return (
    <div
      className={`card p-5 transition-all h-full flex flex-col ${
        isSelected
          ? 'border-[var(--color-primary-500)] ring-2 ring-[var(--color-primary-500)]/15'
          : ''
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-3">
          <div
            className={`w-11 h-11 rounded-full border font-bold text-sm flex items-center justify-center shrink-0 ${
              isSelected
                ? 'bg-[var(--color-primary-700)] text-white border-[var(--color-primary-700)]'
                : avatarTone
            }`}
          >
            {getInitials(m.name)}
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-[var(--color-surface-900)]">
              {m.name}
              {m.age !== null && (
                <span className="font-normal text-sm text-[var(--color-surface-500)]"> · Age {m.age}</span>
              )}
            </h3>
            <p className="text-xs text-[var(--color-surface-500)] mt-0.5">
              {isSelected ? 'Active for product compatibility checks' : 'Available for selection'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSelect}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
              isSelected
                ? 'bg-[var(--color-primary-700)] text-white'
                : 'bg-[var(--color-surface-100)] text-[var(--color-surface-800)] hover:bg-[var(--color-surface-200)]'
            }`}
          >
            {isSelected && <Check className="w-3.5 h-3.5" />}
            <span>{isSelected ? 'Selected' : 'Select for Analysis'}</span>
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${m.name}`}
            className="p-1.5 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] hover:bg-[var(--color-surface-100)] rounded-lg cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRequestDelete}
            aria-label={`Delete ${m.name}`}
            className="p-1.5 text-[var(--color-surface-500)] hover:text-[var(--color-danger-700)] hover:bg-[var(--color-danger-50)] rounded-lg cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 pt-3 border-t border-[var(--color-surface-100)] text-xs">
        <div>
          <span className="font-semibold text-[var(--color-surface-800)]">Food Allergies: </span>
          {m.allergies.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {m.allergies.map((a) => (
                <span key={a} className="badge badge-danger text-[10px] py-0 px-2">
                  {a}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[var(--color-surface-500)]">None</span>
          )}
        </div>
        <div>
          <span className="font-semibold text-[var(--color-surface-800)]">Dietary Restrictions: </span>
          {m.dietaryRestrictions.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {m.dietaryRestrictions.map((r) => (
                <span key={r} className="badge badge-primary text-[10px] py-0 px-2">
                  {r}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[var(--color-surface-500)]">None</span>
          )}
        </div>
        <div>
          <span className="font-semibold text-[var(--color-surface-800)]">Foods to Avoid: </span>
          <span className="text-[var(--color-surface-600)]">
            {m.foodsToAvoid.length > 0 ? m.foodsToAvoid.join(', ') : 'None'}
          </span>
        </div>
        <div>
          <span className="font-semibold text-[var(--color-surface-800)]">Nutritional Preferences: </span>
          <span className="text-[var(--color-surface-600)]">
            {m.nutritionalPreferences.length > 0 ? m.nutritionalPreferences.join(', ') : 'None'}
          </span>
        </div>
        {memberConditions.length > 0 && (
          <div className="sm:col-span-2 pt-1">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-surface-800)]">
              <HeartPulse className="w-3.5 h-3.5 text-[var(--color-primary-700)]" />
              <span>Health Conditions:</span>
            </span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {memberConditions.map((cid) => (
                <span
                  key={cid}
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--color-primary-50)] text-[var(--color-primary-800)] border border-[var(--color-primary-200)]"
                >
                  {conditionNameMap.get(cid) || cid}
                </span>
              ))}
            </div>
          </div>
        )}
        {memberNotes && (
          <div className="sm:col-span-2 pt-1">
            <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-lg bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] text-[11px] text-[var(--color-surface-700)]">
              <StickyNote className="w-3.5 h-3.5 text-[var(--color-surface-500)] shrink-0 mt-0.5" />
              <p className="leading-relaxed">{memberNotes}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
