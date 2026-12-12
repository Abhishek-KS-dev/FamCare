/**
 * Pure state, persistence, migration, and label-formatting helpers for multi-member screening
 * selection (`selectedMemberIds`). Used by `App.tsx`, `HeaderMemberSelector.tsx`, and unit tests.
 */
import type { FamilyMemberRecord } from '../services/api.ts';

export const MAX_SELECTED_MEMBERS = 10;
export const MEMBER_SELECTION_STORAGE_PREFIX = 'famcare_selected_members_';
export const LEGACY_MEMBER_STORAGE_KEYS = ['famcare_selected_member', 'selectedMemberId'] as const;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Toggles a member ID inside the selected IDs list (bounded to `MAX_SELECTED_MEMBERS`).
 *
 * @param currentIds - Currently selected member IDs.
 * @param memberId - Member ID to add or remove.
 * @returns Updated array of selected member IDs.
 */
export function toggleMemberSelection(
  currentIds: string[] | null | undefined,
  memberId: string
): string[] {
  const safeIds = Array.isArray(currentIds) ? currentIds : [];
  if (!memberId) return safeIds;
  if (safeIds.includes(memberId)) {
    return safeIds.filter((id) => id !== memberId);
  }
  if (safeIds.length >= MAX_SELECTED_MEMBERS) {
    return safeIds;
  }
  return [...safeIds, memberId];
}

/**
 * Selects all members in the active family (up to `MAX_SELECTED_MEMBERS`).
 *
 * @param members - Family members in the active group.
 * @returns Array of member IDs.
 */
export function selectAllMembers(members: Pick<FamilyMemberRecord, 'id'>[] | null | undefined): string[] {
  if (!Array.isArray(members)) return [];
  return members
    .filter((m): m is Pick<FamilyMemberRecord, 'id'> => Boolean(m && typeof m.id === 'string' && m.id))
    .slice(0, MAX_SELECTED_MEMBERS)
    .map((m) => m.id);
}

/**
 * Clears all selected members.
 *
 * @returns Empty member ID array `[]`.
 */
export function clearMemberSelection(): string[] {
  return [];
}

/**
 * Formats the collapsed header screening selector label:
 * `"None"` (0), `"manu"` (1), `"manu +2"` (multiple), or `"All (4)"` (all members when > 1).
 *
 * @param selectedMembers - Resolved selected member objects in display order.
 * @param totalMembersCount - Total number of members in the active family group.
 * @returns Concise trigger label string.
 */
export function formatScreeningTriggerLabel(
  selectedMembers: Pick<FamilyMemberRecord, 'name'>[] | null | undefined,
  totalMembersCount: number
): string {
  const safeSelected = Array.isArray(selectedMembers) ? selectedMembers : [];
  const safeTotal = Number.isFinite(totalMembersCount) ? totalMembersCount : 0;
  if (safeSelected.length === 0) return 'None';
  if (safeTotal > 1 && safeSelected.length === safeTotal) {
    return `All (${safeTotal})`;
  }
  if (safeSelected.length === 1) {
    return safeSelected[0]?.name || '1 member';
  }
  return `${safeSelected[0]?.name || 'Member'} +${safeSelected.length - 1}`;
}

/**
 * Persists selected member IDs for a family group in `localStorage` (best-effort `try/catch`).
 *
 * @param familyId - Active family group ID.
 * @param memberIds - Selected member IDs to store.
 * @param storage - Optional storage implementation (defaults to `window.localStorage`).
 */
export function savePersistedMemberIds(
  familyId: string,
  memberIds: string[] | null | undefined,
  storage?: StorageLike | null
): void {
  if (!familyId) return;
  const safeIds = Array.isArray(memberIds) ? memberIds : [];
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(`${MEMBER_SELECTION_STORAGE_PREFIX}${familyId}`, JSON.stringify(safeIds));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

/**
 * Restores per-family selected member IDs from `localStorage`, migrating any legacy
 * single-member selection key on first load and defaulting to `[]` if unset or corrupted.
 *
 * @param familyId - Active family group ID.
 * @param members - Current members belonging to `familyId`.
 * @param storage - Optional storage implementation (defaults to `window.localStorage`).
 * @returns Validated array of member IDs belonging to `members`.
 */
export function loadPersistedMemberIds(
  familyId: string,
  members: Pick<FamilyMemberRecord, 'id'>[] | null | undefined,
  storage?: StorageLike | null
): string[] {
  const safeMembers = Array.isArray(members) ? members : [];
  if (!familyId || safeMembers.length === 0) return [];
  const validIds = new Set(
    safeMembers
      .filter((m): m is Pick<FamilyMemberRecord, 'id'> => Boolean(m && typeof m.id === 'string'))
      .map((m) => m.id)
  );
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);

  if (store) {
    const key = `${MEMBER_SELECTION_STORAGE_PREFIX}${familyId}`;
    try {
      const raw = store.getItem(key);
      if (raw !== null) {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(raw);
        } catch {
          // Handle unquoted single member ID string or corrupted JSON safely
          if (validIds.has(raw)) {
            const migrated = [raw];
            savePersistedMemberIds(familyId, migrated, store);
            return migrated;
          }
          return [];
        }
        if (Array.isArray(parsed)) {
          const valid = parsed
            .filter((id): id is string => typeof id === 'string' && validIds.has(id))
            .slice(0, MAX_SELECTED_MEMBERS);
          return Array.from(new Set(valid));
        }
        if (typeof parsed === 'string' && validIds.has(parsed)) {
          const migrated = [parsed];
          savePersistedMemberIds(familyId, migrated, store);
          return migrated;
        }
        return [];
      }

      // Migrate legacy single-member selection if present
      for (const legacyKey of [...LEGACY_MEMBER_STORAGE_KEYS, `${LEGACY_MEMBER_STORAGE_KEYS[0]}_${familyId}`]) {
        const legacyVal = store.getItem(legacyKey);
        if (legacyVal && validIds.has(legacyVal)) {
          const migrated = [legacyVal];
          savePersistedMemberIds(familyId, migrated, store);
          try {
            store.removeItem(legacyKey);
          } catch {
            // Ignore cleanup failure
          }
          return migrated;
        }
      }
    } catch {
      // Ignore storage read/parse errors and fall back safely.
      return [];
    }
  }

  return [];
}
