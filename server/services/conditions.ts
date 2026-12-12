/**
 * Curated health condition loader and search helpers backed by `server/data/healthConditions.json`.
 * Provides a single local, deterministic source of truth shared between `GET /api/conditions`,
 * member profile route validation, and automated unit tests (zero AI or external API calls).
 */
import healthConditionsRaw from '../data/healthConditions.json' with { type: 'json' };
import type { HealthConditionRecord } from '../types.ts';

const healthConditions: HealthConditionRecord[] = healthConditionsRaw as HealthConditionRecord[];

const conditionByIdMap = new Map<string, HealthConditionRecord>(
  healthConditions.map((c) => [c.id, c])
);

/**
 * Returns the full curated list of household health conditions and life-stage profiles.
 *
 * @returns Read-only array of `HealthConditionRecord` entries from `healthConditions.json`.
 */
export function getAllHealthConditions(): HealthConditionRecord[] {
  return healthConditions;
}

/**
 * Looks up a single health condition record by its canonical ID.
 *
 * @param id - Condition identifier (e.g. `'type_2_diabetes'`).
 * @returns Matching `HealthConditionRecord` or `undefined` if unknown.
 */
export function getHealthConditionById(id: string): HealthConditionRecord | undefined {
  return conditionByIdMap.get(id.trim());
}

/**
 * Checks whether `id` exists in the curated `healthConditions.json` dataset.
 *
 * @param id - Candidate condition ID.
 * @returns `true` if recognized, `false` otherwise.
 */
export function isValidHealthConditionId(id: string): boolean {
  return conditionByIdMap.has(id.trim());
}

/**
 * Identifies any unknown condition IDs inside an untrusted list so routes can reject invalid values.
 *
 * @param ids - Raw condition IDs supplied by a client.
 * @returns Array of invalid/unrecognized ID strings.
 */
export function findUnknownHealthConditionIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const unknown: string[] = [];
  for (const item of ids) {
    if (typeof item !== 'string') {
      unknown.push(String(item));
      continue;
    }
    const clean = item.trim();
    if (!clean || !conditionByIdMap.has(clean)) {
      unknown.push(clean || String(item));
    }
  }
  return unknown;
}

/**
 * Searches health conditions by name, category, or English/Malayalam/Manglish aliases.
 *
 * @param query - Search query string (empty returns the full list).
 * @returns Matching `HealthConditionRecord[]` with exact/prefix name matches ranked first.
 */
export function searchHealthConditions(query: string): HealthConditionRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return healthConditions;

  const exactOrPrefix: HealthConditionRecord[] = [];
  const partialMatches: HealthConditionRecord[] = [];

  for (const cond of healthConditions) {
    const nameLower = cond.name.toLowerCase();
    const aliasLowers = cond.aliases.map((a) => a.toLowerCase());
    const catLower = cond.category.toLowerCase();

    if (
      nameLower.startsWith(q) ||
      aliasLowers.some((a) => a === q || a.startsWith(q))
    ) {
      exactOrPrefix.push(cond);
      continue;
    }

    if (
      nameLower.includes(q) ||
      catLower.includes(q) ||
      aliasLowers.some((a) => a.includes(q))
    ) {
      partialMatches.push(cond);
    }
  }

  return [...exactOrPrefix, ...partialMatches];
}

/**
 * Reports whether a specific value on a condition record is automatically verified
 * by FamCare's compatibility checker (`true` unless explicitly flagged `{ checked: false }`).
 *
 * @param condition - Health condition record from the dataset.
 * @param value - Restriction or preference label on that condition.
 * @returns `false` when explicitly marked unchecked, otherwise `true`.
 */
export function isConditionValueAutoChecked(
  condition: HealthConditionRecord,
  value: string
): boolean {
  const meta = condition.valueChecks?.[value];
  return meta ? meta.checked !== false : true;
}
