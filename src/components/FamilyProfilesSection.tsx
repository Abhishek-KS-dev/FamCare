/**
 * Family Health Profiles screen for creating household groups and managing individual member
 * allergies, dietary restrictions, avoided foods, and nutritional preferences.
 * Connects to `api.createFamily`, `api.createMember`, `api.updateMember`, and `api.deleteMember`.
 */
import { Plus, ShieldCheck, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, type FamilyMemberRecord, type FamilyRecord } from '../services/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import {
  EMPTY_MEMBER_FORM,
  type MemberFormValues,
  parseCommaList,
} from './family-profiles/constants.ts';
import { MemberProfileCard } from './family-profiles/MemberProfileCard.tsx';
import { MemberProfileForm } from './family-profiles/MemberProfileForm.tsx';

interface FamilyProfilesSectionProps {
  families: FamilyRecord[];
  activeFamilyId: string;
  members: FamilyMemberRecord[];
  selectedMemberId: string | null;
  onSelectFamily: (id: string) => void;
  onSelectMember: (id: string | null) => void;
  onDataChanged: () => Promise<void>;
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
  const [formValues, setFormValues] = useState<MemberFormValues>(EMPTY_MEMBER_FORM);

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
    setFormValues(EMPTY_MEMBER_FORM);
  };

  /**
   * Loads an existing family member's saved profile fields into the editor form.
   *
   * @param m - Family member record selected for editing.
   * @returns Nothing.
   */
  const startEdit = (m: FamilyMemberRecord) => {
    setEditingId(m.id);
    setFormValues({
      name: m.name,
      age: m.age !== null ? String(m.age) : '',
      allergies: m.allergies.join(', '),
      dietaryRestrictions: m.dietaryRestrictions.join(', '),
      foodsToAvoid: m.foodsToAvoid.join(', '),
      nutritionalPreferences: m.nutritionalPreferences.join(', '),
    });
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
    if (!formValues.name.trim()) {
      setError('Member name is required.');
      return;
    }

    const parsedAge = formValues.age.trim() ? Number(formValues.age.trim()) : null;
    if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 130)) {
      setError('Age must be between 0 and 130.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: formValues.name.trim(),
        age: parsedAge,
        allergies: parseCommaList(formValues.allergies),
        dietaryRestrictions: parseCommaList(formValues.dietaryRestrictions),
        foodsToAvoid: parseCommaList(formValues.foodsToAvoid),
        nutritionalPreferences: parseCommaList(formValues.nutritionalPreferences),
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
              {members.map((m, idx) => (
                <MemberProfileCard
                  key={m.id}
                  member={m}
                  index={idx}
                  isSelected={m.id === selectedMemberId}
                  onToggleSelect={() => onSelectMember(m.id === selectedMemberId ? null : m.id)}
                  onEdit={() => startEdit(m)}
                  onRequestDelete={() => setPendingDeleteMember(m)}
                />
              ))}
            </div>
          )}
        </div>

        <MemberProfileForm
          editingId={editingId}
          values={formValues}
          saving={saving}
          onChange={setFormValues}
          onCancelEdit={resetForm}
          onSubmit={(e) => void handleSaveMember(e)}
        />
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
