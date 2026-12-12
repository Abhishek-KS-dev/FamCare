/**
 * Add / Edit Family Member form panel with comma-separated inputs and quick-toggle preset chips
 * for common allergies, dietary restrictions, avoided foods, and nutritional preferences.
 * Rendered by `FamilyProfilesSection.tsx`; depends on `./constants.ts` helpers and `lucide-react`.
 */
import { UserPlus, X } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  COMMON_ALLERGIES,
  COMMON_PREFERENCES,
  COMMON_RESTRICTIONS,
  type MemberFormValues,
  parseCommaList,
  toggleListItem,
} from './constants.ts';

interface MemberProfileFormProps {
  editingId: string | null;
  values: MemberFormValues;
  saving: boolean;
  onChange: (next: MemberFormValues) => void;
  onCancelEdit: () => void;
  onSubmit: (e: FormEvent) => void;
}

/**
 * Renders the right-hand member creation/editing form.
 *
 * @param props - Active edit ID, controlled form values, saving state, and change/submit handlers.
 * @returns JSX element for the member profile editor form.
 */
export function MemberProfileForm({
  editingId,
  values,
  saving,
  onChange,
  onCancelEdit,
  onSubmit,
}: MemberProfileFormProps) {
  const updateField = <K extends keyof MemberFormValues>(key: K, value: MemberFormValues[K]) => {
    onChange({ ...values, [key]: value });
  };

  return (
    <form onSubmit={onSubmit} className="lg:col-span-5 card p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
          {editingId ? 'Edit Family Member' : 'Add Family Member'}
        </h2>
        {editingId && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2">
          <label htmlFor="member-name" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
            Name *
          </label>
          <input
            id="member-name"
            type="text"
            required
            value={values.name}
            onChange={(e) => updateField('name', e.target.value)}
            placeholder="e.g. Maya"
            className="input"
          />
        </div>
        <div>
          <label htmlFor="member-age" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
            Age (Opt.)
          </label>
          <input
            id="member-age"
            type="number"
            step="any"
            min="0"
            max="130"
            value={values.age}
            onChange={(e) => updateField('age', e.target.value)}
            placeholder="e.g. 9"
            className="input font-mono tabular-nums"
          />
        </div>
      </div>

      <div>
        <label htmlFor="member-allergies" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
          Food Allergies (comma-separated)
        </label>
        <input
          id="member-allergies"
          type="text"
          value={values.allergies}
          onChange={(e) => updateField('allergies', e.target.value)}
          placeholder="e.g. Peanut, Milk"
          className="input"
        />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {COMMON_ALLERGIES.map((a) => {
            const active = parseCommaList(values.allergies).some((x) => x.toLowerCase() === a.toLowerCase());
            return (
              <button
                key={a}
                type="button"
                onClick={() => updateField('allergies', toggleListItem(values.allergies, a))}
                className={`px-2 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-danger-50)] border-[var(--color-danger-200)] text-[var(--color-danger-700)]'
                    : 'bg-[var(--color-surface-50)] border-[var(--color-surface-200)] text-[var(--color-surface-700)] hover:border-[var(--color-primary-300)]'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {a}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="member-restrictions" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
          Dietary Restrictions (comma-separated)
        </label>
        <input
          id="member-restrictions"
          type="text"
          value={values.dietaryRestrictions}
          onChange={(e) => updateField('dietaryRestrictions', e.target.value)}
          placeholder="e.g. Vegetarian, Gluten Restriction"
          className="input"
        />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {COMMON_RESTRICTIONS.map((r) => {
            const active = parseCommaList(values.dietaryRestrictions).some(
              (x) => x.toLowerCase() === r.toLowerCase()
            );
            return (
              <button
                key={r}
                type="button"
                onClick={() =>
                  updateField('dietaryRestrictions', toggleListItem(values.dietaryRestrictions, r))
                }
                className={`px-2 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-primary-50)] border-[var(--color-primary-200)] text-[var(--color-primary-800)]'
                    : 'bg-[var(--color-surface-50)] border-[var(--color-surface-200)] text-[var(--color-surface-700)] hover:border-[var(--color-primary-300)]'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {r}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="member-avoid" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
          Specific Foods / Ingredients to Avoid
        </label>
        <input
          id="member-avoid"
          type="text"
          value={values.foodsToAvoid}
          onChange={(e) => updateField('foodsToAvoid', e.target.value)}
          placeholder="e.g. Palm oil, Caffeine, Aspartame"
          className="input"
        />
      </div>

      <div>
        <label htmlFor="member-prefs" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
          Nutritional Preferences (Optional)
        </label>
        <input
          id="member-prefs"
          type="text"
          value={values.nutritionalPreferences}
          onChange={(e) => updateField('nutritionalPreferences', e.target.value)}
          placeholder="e.g. Low-Sugar, Low-Sodium"
          className="input"
        />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {COMMON_PREFERENCES.map((p) => {
            const active = parseCommaList(values.nutritionalPreferences).some(
              (x) => x.toLowerCase() === p.toLowerCase()
            );
            return (
              <button
                key={p}
                type="button"
                onClick={() =>
                  updateField('nutritionalPreferences', toggleListItem(values.nutritionalPreferences, p))
                }
                className={`px-2 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-success-50)] border-[var(--color-success-200)] text-[var(--color-success-700)]'
                    : 'bg-[var(--color-surface-50)] border-[var(--color-surface-200)] text-[var(--color-surface-700)] hover:border-[var(--color-primary-300)]'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {p}
              </button>
            );
          })}
        </div>
      </div>

      <button type="submit" disabled={saving} className="btn-primary w-full py-2.5">
        <UserPlus className="w-4 h-4" />
        <span>{saving ? 'Saving...' : editingId ? 'Save Profile Changes' : 'Add Family Member'}</span>
      </button>
    </form>
  );
}
