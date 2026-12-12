/**
 * Pure helper functions for searching curated health conditions, merging auto-filled
 * entries into `MemberFormValues` without duplicates, tracking `autoAdded` provenance,
 * and safely removing only entries owned exclusively by a removed condition.
 */
import type { HealthConditionRecord } from '../../services/api.ts';
import { parseCommaList, toggleListItem, type MemberFormValues } from './constants.ts';

export interface ConditionPreviewSelection {
  dietaryRestrictions: string[];
  foodsToAvoid: string[];
  nutritionalPreferences: string[];
}

/**
 * Filters curated health conditions by English name, category, or English/Malayalam/Manglish aliases.
 *
 * @param conditions - Full catalog returned by `GET /api/conditions`.
 * @param query - User search string typed into the combobox.
 * @returns Matching conditions with prefix matches ranked first.
 */
export function filterConditionsByQuery(
  conditions: HealthConditionRecord[],
  query: string
): HealthConditionRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return conditions;

  const prefixHits: HealthConditionRecord[] = [];
  const containsHits: HealthConditionRecord[] = [];

  for (const cond of conditions) {
    const nameLower = cond.name.toLowerCase();
    const aliasLowers = cond.aliases.map((a) => a.toLowerCase());
    if (nameLower.startsWith(q) || aliasLowers.some((a) => a === q || a.startsWith(q))) {
      prefixHits.push(cond);
      continue;
    }
    if (
      nameLower.includes(q) ||
      cond.category.toLowerCase().includes(q) ||
      aliasLowers.some((a) => a.includes(q))
    ) {
      containsHits.push(cond);
    }
  }

  return [...prefixHits, ...containsHits];
}

/**
 * Finds an existing key in `autoAdded` matching `label` case-insensitively.
 *
 * @param autoAdded - Map of auto-filled entry labels to owning condition IDs.
 * @param label - Candidate restriction, avoided food, or preference string.
 * @returns Matching key and condition ID array if found, otherwise `null`.
 */
export function findAutoAddedOwners(
  autoAdded: Record<string, string[]>,
  label: string
): { key: string; owners: string[] } | null {
  const target = label.trim().toLowerCase();
  if (!target) return null;
  for (const [k, owners] of Object.entries(autoAdded)) {
    if (k.trim().toLowerCase() === target) {
      return { key: k, owners };
    }
  }
  return null;
}

/**
 * Merges a condition's checked entries into `dietaryRestrictions`, `foodsToAvoid`, and
 * `nutritionalPreferences` (case-insensitive, zero duplicates) and updates `autoAdded`.
 * Never touches `allergies`. Entries already added manually before selecting a condition
 * are preserved without attaching ownership to the condition.
 *
 * @param values - Current `MemberFormValues` state.
 * @param condition - Condition being applied.
 * @param selected - Selected entries checked in the condition preview UI.
 * @returns Updated `MemberFormValues` with merged fields, `conditions`, and `autoAdded`.
 */
export function applyConditionToMemberForm(
  values: MemberFormValues,
  condition: HealthConditionRecord,
  selected: ConditionPreviewSelection
): MemberFormValues {
  const nextAutoAdded: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(values.autoAdded)) {
    nextAutoAdded[k] = [...v];
  }

  const mergeField = (currentText: string, incoming: string[]): string => {
    let updatedText = currentText;
    for (const rawEntry of incoming) {
      const entry = rawEntry.trim();
      if (!entry) continue;

      const existingItems = parseCommaList(updatedText);
      const existingMatch = existingItems.find((x) => x.toLowerCase() === entry.toLowerCase());

      if (!existingMatch) {
        updatedText = toggleListItem(updatedText, entry);
        nextAutoAdded[entry] = [condition.id];
      } else {
        // Only append ownership if the existing entry was already auto-added by a condition;
        // if the user entered it manually beforehand, keep it manual so removing the condition keeps it.
        const existingAuto = findAutoAddedOwners(nextAutoAdded, existingMatch);
        if (existingAuto) {
          if (!existingAuto.owners.includes(condition.id)) {
            nextAutoAdded[existingAuto.key] = [...existingAuto.owners, condition.id];
          }
        }
      }
    }
    return updatedText;
  };

  const nextRestrictions = mergeField(values.dietaryRestrictions, selected.dietaryRestrictions);
  const nextAvoid = mergeField(values.foodsToAvoid, selected.foodsToAvoid);
  const nextPrefs = mergeField(values.nutritionalPreferences, selected.nutritionalPreferences);
  const nextConditions = values.conditions.includes(condition.id)
    ? values.conditions
    : [...values.conditions, condition.id];

  return {
    ...values,
    dietaryRestrictions: nextRestrictions,
    foodsToAvoid: nextAvoid,
    nutritionalPreferences: nextPrefs,
    conditions: nextConditions,
    autoAdded: nextAutoAdded,
  };
}

/**
 * Removes a condition tag from `values.conditions` and removes only those auto-added entries
 * that no remaining selected condition still requires and that the user did not add manually.
 * Never modifies `allergies`.
 *
 * @param values - Current `MemberFormValues` state.
 * @param conditionId - ID of the condition tag being removed.
 * @returns Updated `MemberFormValues` after pruning exclusively owned auto-added entries.
 */
export function removeConditionFromMemberForm(
  values: MemberFormValues,
  conditionId: string
): MemberFormValues {
  const remainingConditions = values.conditions.filter((id) => id !== conditionId);
  const remainingSet = new Set(remainingConditions);

  const nextAutoAdded: Record<string, string[]> = {};
  const entriesToRemove: string[] = [];

  for (const [entryKey, owners] of Object.entries(values.autoAdded)) {
    if (!owners.includes(conditionId)) {
      const stillValidOwners = owners.filter((id) => remainingSet.has(id));
      if (stillValidOwners.length > 0) {
        nextAutoAdded[entryKey] = stillValidOwners;
      }
      continue;
    }

    const survivingOwners = owners.filter((id) => id !== conditionId && remainingSet.has(id));
    if (survivingOwners.length > 0) {
      nextAutoAdded[entryKey] = survivingOwners;
    } else {
      entriesToRemove.push(entryKey.toLowerCase());
    }
  }

  const removeSet = new Set(entriesToRemove);
  const stripRemoved = (text: string): string =>
    parseCommaList(text)
      .filter((item) => !removeSet.has(item.toLowerCase()))
      .join(', ');

  return {
    ...values,
    dietaryRestrictions: stripRemoved(values.dietaryRestrictions),
    foodsToAvoid: stripRemoved(values.foodsToAvoid),
    nutritionalPreferences: stripRemoved(values.nutritionalPreferences),
    conditions: remainingConditions,
    autoAdded: nextAutoAdded,
  };
}

/**
 * Cleans up `autoAdded` provenance whenever the user manually edits text inputs or chips
 * so deleted items are no longer marked auto-added if re-added manually later.
 *
 * @param values - Updated `MemberFormValues` after a manual text or chip change.
 * @returns `MemberFormValues` with stale `autoAdded` keys pruned.
 */
export function syncAutoAddedAfterManualEdit(values: MemberFormValues): MemberFormValues {
  const activeLower = new Set(
    [
      ...parseCommaList(values.dietaryRestrictions),
      ...parseCommaList(values.foodsToAvoid),
      ...parseCommaList(values.nutritionalPreferences),
    ].map((x) => x.toLowerCase())
  );

  const nextAutoAdded: Record<string, string[]> = {};
  for (const [key, owners] of Object.entries(values.autoAdded)) {
    if (activeLower.has(key.toLowerCase()) && owners.length > 0) {
      nextAutoAdded[key] = owners;
    }
  }

  return {
    ...values,
    autoAdded: nextAutoAdded,
  };
}

/**
 * Reports whether an entry string is explicitly marked `checked: false` on a condition
 * (meaning the profile saves it for reference, but `deterministicRules.ts` does not auto-check it).
 *
 * @param conditionsCatalog - Loaded list of health conditions.
 * @param entry - Entry label to check.
 * @returns `true` if any condition marks this label `checked: false`.
 */
export function isValueUncheckedInCatalog(
  conditionsCatalog: HealthConditionRecord[],
  entry: string
): boolean {
  const target = entry.trim().toLowerCase();
  if (!target) return false;
  for (const cond of conditionsCatalog) {
    if (!cond.valueChecks) continue;
    for (const [key, meta] of Object.entries(cond.valueChecks)) {
      if (key.trim().toLowerCase() === target && meta?.checked === false) {
        return true;
      }
    }
  }
  return false;
}

export interface ManualEntriesSummary {
  totalCount: number;
  allergies: string[];
  dietaryRestrictions: string[];
  foodsToAvoid: string[];
  nutritionalPreferences: string[];
}

/**
 * Computes parsed chip lists and total entry count for the 4 manual profile fields
 * (`allergies`, `dietaryRestrictions`, `foodsToAvoid`, `nutritionalPreferences`).
 *
 * @param values - Current `MemberFormValues`.
 * @returns Grouped arrays and total entry count.
 */
export function getManualEntriesSummary(values: MemberFormValues): ManualEntriesSummary {
  const allergies = parseCommaList(values.allergies);
  const dietaryRestrictions = parseCommaList(values.dietaryRestrictions);
  const foodsToAvoid = parseCommaList(values.foodsToAvoid);
  const nutritionalPreferences = parseCommaList(values.nutritionalPreferences);
  return {
    totalCount:
      allergies.length +
      dietaryRestrictions.length +
      foodsToAvoid.length +
      nutritionalPreferences.length,
    allergies,
    dietaryRestrictions,
    foodsToAvoid,
    nutritionalPreferences,
  };
}

/**
 * Determines whether the `"Add manually"` section should start expanded when opening the form:
 * collapsed by default for new members, and open by default when editing a member who already
 * has any allergies, restrictions, foods to avoid, or nutritional preferences.
 *
 * @param editingId - Active member ID when editing, or `null` when creating a new member.
 * @param values - Initial `MemberFormValues` loaded into the dialog.
 * @returns `true` if manual entries should start expanded, `false` otherwise.
 */
export function getInitialManualSectionOpen(
  editingId: string | null,
  values: MemberFormValues
): boolean {
  if (!editingId) return false;
  return getManualEntriesSummary(values).totalCount > 0;
}

/**
 * Checks whether a validation or API error message relates to one of the manual entry fields
 * so the collapsed manual section can auto-expand to reveal the field.
 *
 * @param errorMessage - Validation or server error string.
 * @returns `true` if the manual entries section should auto-expand.
 */
export function shouldAutoExpandManualOnError(errorMessage: string | null | undefined): boolean {
  if (!errorMessage) return false;
  return /\b(allerg|restriction|avoid|preference|dietary|nutrition)/i.test(errorMessage);
}
