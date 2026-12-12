/**
 * Shared request input sanitization helpers (`sanitizeString`, `sanitizeStringArray`,
 * `sanitizeOptionalNumber`) that strip control characters and clamp values safely.
 * Called across all route modules and middleware; no external runtime dependencies.
 */

/**
 * Cleans an untrusted text input by removing invisible control characters, trimming
 * whitespace, and truncating it to a safe maximum length.
 *
 * @param value - Unknown raw input value from query/body parameters.
 * @param maxLen - Maximum allowed string length (defaults to 200).
 * @returns Cleaned string, or empty string if input was not a string.
 */
export function sanitizeString(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  // Remove ASCII control characters and trim whitespace to prevent injection/layout issues
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

/**
 * Cleans an array of strings by sanitizing each element, removing empty items and
 * case-insensitive duplicates, and capping the total list size.
 *
 * @param value - Unknown raw value expected to be an array of strings.
 * @param maxItems - Maximum number of items kept in the returned array (defaults to 40).
 * @param maxLen - Maximum character length per item (defaults to 80).
 * @returns Deduplicated array of clean strings.
 */
export function sanitizeStringArray(value: unknown, maxItems = 40, maxLen = 80): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const s = sanitizeString(item, maxLen);
    if (!s) continue;
    const key = s.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(s);
    }
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

/**
 * Converts an optional numeric input into a bounded number rounded to 3 decimal places,
 * returning `null` if missing, non-numeric, or outside the allowed range.
 *
 * @param value - Unknown input value (number, numeric string, empty, or null).
 * @param min - Minimum valid numeric value (defaults to 0).
 * @param max - Maximum valid numeric value (defaults to 1,000,000).
 * @returns Sanitized number rounded to 3 decimals, or `null` when absent/invalid.
 */
export function sanitizeOptionalNumber(value: unknown, min = 0, max = 1000000): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1000) / 1000;
}

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Normalizes and validates a list of health condition IDs against the curated catalog,
 * separating valid deduplicated IDs from any unrecognized values so routes can reject invalid input.
 *
 * @param value - Unknown raw input (expected `string[]` or omitted).
 * @param validIds - Set of valid condition IDs loaded from `healthConditions.json`.
 * @param maxItems - Maximum allowed conditions per member (defaults to 30).
 * @returns `{ valid, unknown, invalidFormat }`.
 */
export function sanitizeConditionIds(
  value: unknown,
  validIds: ReadonlySet<string>,
  maxItems = 30
): { valid: string[]; unknown: string[]; invalidFormat: boolean } {
  if (value === undefined || value === null) {
    return { valid: [], unknown: [], invalidFormat: false };
  }
  if (!Array.isArray(value)) {
    return { valid: [], unknown: [], invalidFormat: true };
  }

  const seen = new Set<string>();
  const valid: string[] = [];
  const unknown: string[] = [];

  for (const item of value) {
    if (typeof item !== 'string') {
      unknown.push(String(item));
      continue;
    }
    const clean = sanitizeString(item, 60);
    if (!clean) continue;
    if (!validIds.has(clean)) {
      unknown.push(clean);
      continue;
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
    if (valid.length >= maxItems) break;
  }

  return { valid, unknown, invalidFormat: false };
}

/**
 * Sanitizes an `autoAdded` provenance map (`{ [entryLabel]: conditionId[] }`), removing
 * unsafe keys, capping size, and optionally filtering condition IDs against `validIds`.
 *
 * @param value - Unknown raw object or Map stored/submitted for `autoAdded`.
 * @param validIds - Optional set of allowed condition IDs.
 * @returns Clean `Record<string, string[]>` safe to store and serialize.
 */
export function sanitizeAutoAddedRecord(
  value: unknown,
  validIds?: ReadonlySet<string>
): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const entries: Array<[unknown, unknown]> =
    value instanceof Map ? Array.from(value.entries()) : Object.entries(value as Record<string, unknown>);

  const result: Record<string, string[]> = {};
  let count = 0;

  for (const [rawKey, rawList] of entries) {
    if (typeof rawKey !== 'string' || UNSAFE_OBJECT_KEYS.has(rawKey)) continue;
    const cleanKey = sanitizeString(rawKey, 80);
    if (!cleanKey) continue;

    const cleanConds = sanitizeStringArray(rawList, 30, 60).filter((cid) =>
      validIds ? validIds.has(cid) : true
    );
    if (cleanConds.length === 0) continue;

    result[cleanKey] = cleanConds;
    count++;
    if (count >= 100) break;
  }

  return result;
}
