/**
 * Card displaying one family member's avatar, active screening toggle, edit/delete actions,
 * and saved allergies, dietary restrictions, avoided foods, and preferences.
 * Rendered by `FamilyProfilesSection.tsx`; depends on `FamilyMemberRecord` types and `./constants.ts`.
 */
import { Check, Pencil, Trash2 } from 'lucide-react';
import type { FamilyMemberRecord } from '../../services/api.ts';
import { AVATAR_TONES, getInitials } from './constants.ts';

interface MemberProfileCardProps {
  member: FamilyMemberRecord;
  index: number;
  isSelected: boolean;
  onToggleSelect: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
}

/**
 * Renders a single family member profile card inside the Members column.
 *
 * @param props - Member record, color index, selection state, and action callbacks.
 * @returns JSX element for the family member card.
 */
export function MemberProfileCard({
  member: m,
  index,
  isSelected,
  onToggleSelect,
  onEdit,
  onRequestDelete,
}: MemberProfileCardProps) {
  const avatarTone = AVATAR_TONES[index % AVATAR_TONES.length];

  return (
    <div
      className={`card p-5 transition-all ${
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
      </div>
    </div>
  );
}
