/**
 * Account & Configuration Settings screen for updating user name and currency, changing the
 * account password, renaming or deleting family groups, and viewing backend service status.
 * Connects to `api.updateProfile`, `api.updatePassword`, `api.updateFamily`, and `api.deleteFamily`.
 */
import { Database, KeyRound, Save, Trash2, UserCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, type AuthUser, type FamilyRecord, type HealthResponse } from '../services/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface SettingsSectionProps {
  user: AuthUser;
  families: FamilyRecord[];
  health: HealthResponse | null;
  onUserUpdated: (user: AuthUser) => void;
  onFamiliesChanged: () => Promise<void>;
}

/**
 * Renders profile preferences, password rotation, family group management, and system
 * integration status (`health`). Depends on `user`, `families`, and `health` props from `App.tsx`
 * and persists edits via `api.updateProfile`, `api.updatePassword`, and family endpoints.
 *
 * @param props - Authenticated user, family groups, server health snapshot, and refresh callbacks.
 * @returns JSX element for the Settings screen.
 */
export function SettingsSection({
  user,
  families,
  health,
  onUserUpdated,
  onFamiliesChanged,
}: SettingsSectionProps) {
  const [name, setName] = useState(user.name);
  const [currency, setCurrency] = useState(user.currency || 'USD');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passSaving, setPassSaving] = useState(false);
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);

  const [familyErr, setFamilyErr] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [pendingDeleteFamily, setPendingDeleteFamily] = useState<FamilyRecord | null>(null);
  const [deletingFamily, setDeletingFamily] = useState(false);

  /**
   * Saves updated display name and preferred currency via `api.updateProfile`.
   *
   * @param e - Form submit event.
   * @returns Promise that resolves once the profile update completes.
   */
  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileErr(null);
    setProfileMsg(null);
    setProfileSaving(true);
    try {
      const { user: updated } = await api.updateProfile({ name: name.trim(), currency });
      onUserUpdated(updated);
      setProfileMsg('Profile preferences updated.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  /**
   * Submits the current and new password to `api.updatePassword` and clears both inputs on success.
   *
   * @param e - Form submit event.
   * @returns Promise that resolves once password rotation finishes.
   */
  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPassErr(null);
    setPassMsg(null);
    setPassSaving(true);
    try {
      const res = await api.updatePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPassMsg(res.message);
    } catch (err) {
      setPassErr(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPassSaving(false);
    }
  };

  /**
   * Renames a family group via `api.updateFamily` and refreshes family list state in `App.tsx`.
   *
   * @param id - ID of the family group to rename.
   * @returns Promise that resolves once renamed and reloaded.
   */
  const handleRenameFamily = async (id: string) => {
    if (!renameText.trim()) return;
    setFamilyErr(null);
    try {
      await api.updateFamily(id, renameText.trim());
      setRenamingId(null);
      setRenameText('');
      await onFamiliesChanged();
    } catch (err) {
      setFamilyErr(err instanceof Error ? err.message : 'Unable to rename group.');
    }
  };

  /**
   * Deletes a family group via `api.deleteFamily` and triggers `onFamiliesChanged`.
   *
   * @param id - ID of the family group to delete.
   * @returns Promise that resolves once deleted and reloaded.
   */
  const handleDeleteFamily = async (id: string) => {
    setFamilyErr(null);
    setDeletingFamily(true);
    try {
      await api.deleteFamily(id);
      setPendingDeleteFamily(null);
      await onFamiliesChanged();
    } catch (err) {
      setFamilyErr(err instanceof Error ? err.message : 'Unable to delete group.');
    } finally {
      setDeletingFamily(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
          Account & Configuration
        </p>
        <h1 className="section-title">Settings</h1>
        <p className="mt-1 text-sm text-[var(--color-surface-600)]">
          Manage your profile, currency display, security credentials, and family groups.
        </p>
      </div>

      {/* User Profile */}
      <form onSubmit={(e) => void handleSaveProfile(e)} className="card p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-[var(--color-primary-700)]" />
          <span>Profile Preferences</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="settings-name" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Full Name
            </label>
            <input
              id="settings-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="settings-email" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Email Address
            </label>
            <input
              id="settings-email"
              type="email"
              disabled
              value={user.email}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="settings-currency" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Budget Currency
            </label>
            <select
              id="settings-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="input"
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="INR">INR (₹)</option>
              <option value="CAD">CAD (CA$)</option>
              <option value="AUD">AUD (A$)</option>
            </select>
          </div>
        </div>

        {profileErr && <p className="text-xs text-[var(--color-danger-700)] font-medium">{profileErr}</p>}
        {profileMsg && <p className="text-xs text-[var(--color-success-700)] font-medium">{profileMsg}</p>}

        <button type="submit" disabled={profileSaving} className="btn-primary text-xs py-2 px-4">
          <Save className="w-3.5 h-3.5" />
          <span>{profileSaving ? 'Saving...' : 'Save Changes'}</span>
        </button>
      </form>

      {/* Security / Password */}
      <form onSubmit={(e) => void handleChangePassword(e)} className="card p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--color-primary-700)]" />
          <span>Update Password</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="settings-curr-pw" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Current Password
            </label>
            <input
              id="settings-curr-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="settings-new-pw" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              New Password (min 8 chars)
            </label>
            <input
              id="settings-new-pw"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input"
            />
          </div>
        </div>

        {passErr && <p className="text-xs text-[var(--color-danger-700)] font-medium">{passErr}</p>}
        {passMsg && <p className="text-xs text-[var(--color-success-700)] font-medium">{passMsg}</p>}

        <button type="submit" disabled={passSaving} className="btn-secondary text-xs py-2 px-4">
          {passSaving ? 'Updating...' : 'Change Password'}
        </button>
      </form>

      {/* Manage Family Groups */}
      <div className="card p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">Family Groups</h2>
        {familyErr && <p className="text-xs text-[var(--color-danger-700)] font-medium">{familyErr}</p>}
        <div className="divide-y divide-[var(--color-surface-100)]">
          {families.map((fam) => (
            <div key={fam.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              {renamingId === fam.id ? (
                <div className="flex items-center gap-2 flex-1 max-w-sm">
                  <input
                    type="text"
                    aria-label="Rename family group"
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    className="input py-1.5 text-sm flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRenameFamily(fam.id)}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingId(null)}
                    className="btn-ghost text-xs py-1.5 px-2.5"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <span className="text-sm font-semibold text-[var(--color-surface-900)]">{fam.name}</span>
              )}

              <div className="flex items-center gap-3">
                {renamingId !== fam.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingId(fam.id);
                      setRenameText(fam.name);
                    }}
                    className="text-xs font-semibold text-[var(--color-primary-700)] hover:underline cursor-pointer"
                  >
                    Rename
                  </button>
                )}
                {families.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteFamily(fam)}
                    aria-label={`Delete family group ${fam.name}`}
                    className="p-1.5 text-[var(--color-surface-500)] hover:text-[var(--color-danger-700)] hover:bg-[var(--color-danger-50)] rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Data Source & Architecture Info */}
      {health && (
        <div className="card p-6 space-y-2.5 text-xs text-[var(--color-surface-600)]">
          <h2 className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center gap-2">
            <Database className="w-4 h-4 text-[var(--color-primary-700)]" />
            <span>Integration Architecture</span>
          </h2>
          <p>
            <span className="font-semibold text-[var(--color-surface-900)]">External Food Data Source:</span>{' '}
            {health.externalFoodApi} (exclusive food API)
          </p>
          <p>
            <span className="font-semibold text-[var(--color-surface-900)]">Database Storage:</span>{' '}
            {health.storageMode === 'mongodb' ? 'MongoDB via Mongoose' : 'Local Persistent Store (Mongoose ready)'} —{' '}
            {health.storageNotice}
          </p>
          <p>
            <span className="font-semibold text-[var(--color-surface-900)]">Food Intelligence Agent:</span>{' '}
            {health.geminiConfigured
              ? 'Server-side Gemini function calling enabled with deterministic safety guardrails.'
              : 'Running in deterministic backend mode (add GEMINI_API_KEY in server secrets for Gemini tool orchestration).'}
          </p>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteFamily)}
        title="Delete family group?"
        description={
          pendingDeleteFamily
            ? `Delete family group "${pendingDeleteFamily.name}"? This removes the group and its member profiles.`
            : ''
        }
        loading={deletingFamily}
        onCancel={() => setPendingDeleteFamily(null)}
        onConfirm={() => {
          if (pendingDeleteFamily) return handleDeleteFamily(pendingDeleteFamily.id);
        }}
      />
    </div>
  );
}
