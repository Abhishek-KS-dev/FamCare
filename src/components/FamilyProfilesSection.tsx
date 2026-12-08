/**
 * Family Health Profiles screen for creating household groups and managing individual member
 * allergies, dietary restrictions, avoided foods, and nutritional preferences.
 * Connects to `api.createFamily`, `api.createMember`, `api.updateMember`, and `api.deleteMember`.
 */
import { Check, Pencil, Plus, ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, type FamilyMemberRecord, type FamilyRecord } from '../services/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface FamilyProfilesSectionProps {
  families: FamilyRecord[];
  activeFamilyId: string;
  members: FamilyMemberRecord[];
  selectedMemberId: string | null;
  onSelectFamily: (id: string) => void;
  onSelectMember: (id: string | null) => void;
  onDataChanged: () => Promise<void>;
}

const COMMON_ALLERGIES = ['Peanut', 'Tree Nuts', 'Milk', 'Egg', 'Soy', 'Wheat', 'Fish', 'Shellfish', 'Sesame'];
const COMMON_RESTRICTIONS = ['Vegetarian', 'Vegan', 'Lactose Intolerance', 'Gluten Restriction', 'Dairy-Free', 'Halal', 'Kosher'];
const COMMON_PREFERENCES = ['Low-Sugar', 'Low-Sodium', 'Low-Fat', 'Low-Calorie', 'High-Protein', 'High-Fiber'];

const AVATAR_TONES = [
  'bg-teal-100 text-teal-800 border-teal-200',
  'bg-amber-100 text-amber-800 border-amber-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-sky-100 text-sky-800 border-sky-200',
  'bg-rose-100 text-rose-800 border-rose-200',
];

/**
 * Extracts 1–2 uppercase avatar initials from a person's display name.
 *
 * @param name - Full or single-word member name.
 * @returns Up to two uppercase characters, or `'?'` if blank.
 */
function getInitials(name: string): string {
  // Split on any run of whitespace (`\s+`) to handle multi-word names cleanly.
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Converts a comma-separated input string into a trimmed array of non-empty items.
 *
 * @param text - Comma-delimited user input string.
 * @returns Array of cleaned string tokens.
 */
function parseCommaList(text: string): string[] {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Adds or removes a preset tag inside a comma-separated text input string (case-insensitively).
 *
 * @param currentText - Existing comma-separated field value.
 * @param item - Tag label to toggle on or off.
 * @returns Updated comma-separated string with the tag added or removed.
 */
function toggleListItem(currentText: string, item: string): string {
  const list = parseCommaList(currentText);
  const exists = list.some((x) => x.toLowerCase() === item.toLowerCase());
  const next = exists
    ? list.filter((x) => x.toLowerCase() !== item.toLowerCase())
    : [...list, item];
  return next.join(', ');
}

/**
 * Manages household family groups and per-member health profiles (allergies, restrictions,
 * avoided foods, and nutrition targets) with quick-toggle chips and a privacy notice.
 * Depends on `families`, `members`, and `selectedMemberId` from `App.tsx`, plus family/member APIs.
 *
 * @param props - Family list, active family/member IDs, and state refresh/selection callbacks.
 * @returns JSX element for the Family Health Profiles screen.
 */
export function FamilyProfilesSection({
  families,
  activeFamilyId,
  members,
  selectedMemberId,
  onSelectFamily,
  onSelectMember,
  onDataChanged,
}: FamilyProfilesSectionProps) {
  const [newFamilyName, setNewFamilyName] = useState('');
  const [creatingFamily, setCreatingFamily] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [allergies, setAllergies] = useState('');
  const [dietaryRestrictions, setDietaryRestrictions] = useState('');
  const [foodsToAvoid, setFoodsToAvoid] = useState('');
  const [nutritionalPreferences, setNutritionalPreferences] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDeleteMember, setPendingDeleteMember] = useState<FamilyMemberRecord | null>(null);
  const [deletingMember, setDeletingMember] = useState(false);

  /**
   * Clears the member creation/editing form back to empty defaults.
   *
   * @returns Nothing.
   */
  const resetForm = () => {
    setEditingId(null);
    setName('');
    setAge('');
    setAllergies('');
    setDietaryRestrictions('');
    setFoodsToAvoid('');
    setNutritionalPreferences('');
  };

  /**
   * Loads an existing family member's saved profile fields into the editor form.
   *
   * @param m - Family member record selected for editing.
   * @returns Nothing.
   */
  const startEdit = (m: FamilyMemberRecord) => {
    setEditingId(m.id);
    setName(m.name);
    setAge(m.age !== null ? String(m.age) : '');
    setAllergies(m.allergies.join(', '));
    setDietaryRestrictions(m.dietaryRestrictions.join(', '));
    setFoodsToAvoid(m.foodsToAvoid.join(', '));
    setNutritionalPreferences(m.nutritionalPreferences.join(', '));
    setError(null);
    setNotice(null);
  };

  /**
   * Creates a new named family group via `api.createFamily` and switches active selection to it.
   *
   * @param e - Form submit event.
   * @returns Promise that resolves after creating and reloading families.
   */
  const handleCreateFamily = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFamilyName.trim()) return;
    setError(null);
    setCreatingFamily(true);
    try {
      const { family } = await api.createFamily(newFamilyName.trim());
      setNewFamilyName('');
      await onDataChanged();
      onSelectFamily(family.id);
      setNotice(`Created family group "${family.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create family group.');
    } finally {
      setCreatingFamily(false);
    }
  };

  /**
   * Validates form inputs (name and 0–130 age bounds) and either creates a new family member
   * (`api.createMember`) or updates an existing one (`api.updateMember`).
   *
   * @param e - Form submit event.
   * @returns Promise that resolves once saved and parent state reloads.
   */
  const handleSaveMember = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!name.trim()) {
      setError('Member name is required.');
      return;
    }

    const parsedAge = age.trim() ? Number(age.trim()) : null;
    if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 130)) {
      setError('Age must be between 0 and 130.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        age: parsedAge,
        allergies: parseCommaList(allergies),
        dietaryRestrictions: parseCommaList(dietaryRestrictions),
        foodsToAvoid: parseCommaList(foodsToAvoid),
        nutritionalPreferences: parseCommaList(nutritionalPreferences),
      };

      if (editingId) {
        await api.updateMember(editingId, payload);
        setNotice(`Updated profile for ${payload.name}.`);
      } else {
        const { member } = await api.createMember({ familyId: activeFamilyId, ...payload });
        if (!selectedMemberId) onSelectMember(member.id);
        setNotice(`Added family member ${member.name}.`);
      }

      resetForm();
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save family member.');
    } finally {
      setSaving(false);
    }
  };

  /**
   * Deletes a family member profile via `api.deleteMember` and clears selection if they were active.
   *
   * @param member - Member record to remove.
   * @returns Promise that resolves once deletion and state reload finish.
   */
  const handleDeleteMember = async (member: FamilyMemberRecord) => {
    setError(null);
    setDeletingMember(true);
    try {
      await api.deleteMember(member.id);
      if (selectedMemberId === member.id) {
        onSelectMember(null);
      }
      if (editingId === member.id) resetForm();
      setPendingDeleteMember(null);
      await onDataChanged();
      setNotice(`Removed ${member.name} from family profiles.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete member.');
    } finally {
      setDeletingMember(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
          Family Management · Privacy-Protected Profiles
        </p>
        <h1 className="section-title">Family Health Profiles</h1>
        <p className="mt-1 text-sm text-[var(--color-surface-600)] max-w-2xl">
          Create household groups and maintain independent dietary profiles. Select any member to automatically screen scanned products against their allergies and preferences.
        </p>
      </div>

      {/* Privacy Guarantee Notice */}
      <div className="card bg-[var(--color-primary-50)]/50 border-[var(--color-primary-200)] p-4 flex items-start gap-3 text-xs text-[var(--color-surface-700)]">
        <ShieldCheck className="w-4 h-4 text-[var(--color-primary-700)] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <span className="font-bold text-[var(--color-surface-900)]">Privacy & Safety Architecture:</span> FamCare never requests medical reports or sensitive clinical records. Family profiles are restricted to your authenticated account, evaluated strictly via deterministic backend rules, and never sent directly to external AI services.
        </p>
      </div>

      {/* Family Group Selector & Creation */}
      <div className="card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[var(--color-surface-600)] mr-1">Family Group:</span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--color-surface-100)] border border-[var(--color-surface-200)] rounded-xl">
            {families.map((fam) => (
              <button
                key={fam.id}
                type="button"
                onClick={() => onSelectFamily(fam.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  fam.id === activeFamilyId
                    ? 'bg-white text-[var(--color-primary-800)] shadow-xs'
                    : 'text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)]'
                }`}
              >
                {fam.name}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={(e) => void handleCreateFamily(e)} className="flex items-center gap-2">
          <input
            type="text"
            aria-label="New family group name"
            value={newFamilyName}
            onChange={(e) => setNewFamilyName(e.target.value)}
            placeholder="New family group name"
            className="input py-1.5 px-3 text-xs w-48"
          />
          <button
            type="submit"
            disabled={creatingFamily || !newFamilyName.trim()}
            className="btn-secondary text-xs py-1.5 px-3 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Group</span>
          </button>
        </form>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] text-xs text-[var(--color-success-700)]">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Existing Family Members List */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
              Members ({members.length})
            </h2>
            {selectedMemberId && (
              <button
                type="button"
                onClick={() => onSelectMember(null)}
                className="text-xs font-medium text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] cursor-pointer"
              >
                Clear Active Selection
              </button>
            )}
          </div>

          {members.length === 0 ? (
            <div className="card p-8 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[var(--color-surface-100)] text-[var(--color-surface-500)] flex items-center justify-center mx-auto">
                <Users className="w-6 h-6" strokeWidth={1.6} />
              </div>
              <p className="text-sm font-semibold text-[var(--color-surface-900)]">No family members in this group yet</p>
              <p className="text-xs text-[var(--color-surface-500)]">
                Use the form on the right to add your first member profile (e.g., with Peanut allergy or Lactose intolerance).
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {members.map((m, idx) => {
                const isSelected = m.id === selectedMemberId;
                const avatarTone = AVATAR_TONES[idx % AVATAR_TONES.length];
                return (
                  <div
                    key={m.id}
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
                          onClick={() => onSelectMember(isSelected ? null : m.id)}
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
                          onClick={() => startEdit(m)}
                          aria-label={`Edit ${m.name}`}
                          className="p-1.5 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] hover:bg-[var(--color-surface-100)] rounded-lg cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteMember(m)}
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
              })}
            </div>
          )}
        </div>

        {/* Add / Edit Member Form */}
        <form onSubmit={(e) => void handleSaveMember(e)} className="lg:col-span-5 card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
              {editingId ? 'Edit Family Member' : 'Add Family Member'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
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
                value={name}
                onChange={(e) => setName(e.target.value)}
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
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="e.g. 9"
                className="input font-mono tabular-nums"
              />
            </div>
          </div>

          {/* Allergies */}
          <div>
            <label htmlFor="member-allergies" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Food Allergies (comma-separated)
            </label>
            <input
              id="member-allergies"
              type="text"
              value={allergies}
              onChange={(e) => setAllergies(e.target.value)}
              placeholder="e.g. Peanut, Milk"
              className="input"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {COMMON_ALLERGIES.map((a) => {
                const active = parseCommaList(allergies).some((x) => x.toLowerCase() === a.toLowerCase());
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAllergies(toggleListItem(allergies, a))}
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

          {/* Dietary Restrictions */}
          <div>
            <label htmlFor="member-restrictions" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Dietary Restrictions (comma-separated)
            </label>
            <input
              id="member-restrictions"
              type="text"
              value={dietaryRestrictions}
              onChange={(e) => setDietaryRestrictions(e.target.value)}
              placeholder="e.g. Vegetarian, Gluten Restriction"
              className="input"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {COMMON_RESTRICTIONS.map((r) => {
                const active = parseCommaList(dietaryRestrictions).some(
                  (x) => x.toLowerCase() === r.toLowerCase()
                );
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDietaryRestrictions(toggleListItem(dietaryRestrictions, r))}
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

          {/* Foods to Avoid */}
          <div>
            <label htmlFor="member-avoid" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Specific Foods / Ingredients to Avoid
            </label>
            <input
              id="member-avoid"
              type="text"
              value={foodsToAvoid}
              onChange={(e) => setFoodsToAvoid(e.target.value)}
              placeholder="e.g. Palm oil, Caffeine, Aspartame"
              className="input"
            />
          </div>

          {/* Nutritional Preferences */}
          <div>
            <label htmlFor="member-prefs" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Nutritional Preferences (Optional)
            </label>
            <input
              id="member-prefs"
              type="text"
              value={nutritionalPreferences}
              onChange={(e) => setNutritionalPreferences(e.target.value)}
              placeholder="e.g. Low-Sugar, Low-Sodium"
              className="input"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {COMMON_PREFERENCES.map((p) => {
                const active = parseCommaList(nutritionalPreferences).some(
                  (x) => x.toLowerCase() === p.toLowerCase()
                );
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setNutritionalPreferences(toggleListItem(nutritionalPreferences, p))}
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
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteMember)}
        title="Delete family member?"
        description={
          pendingDeleteMember
            ? `Remove "${pendingDeleteMember.name}" and all of their saved allergies, dietary restrictions, and preferences?`
            : ''
        }
        loading={deletingMember}
        onCancel={() => setPendingDeleteMember(null)}
        onConfirm={() => {
          if (pendingDeleteMember) return handleDeleteMember(pendingDeleteMember);
        }}
      />
    </div>
  );
}
