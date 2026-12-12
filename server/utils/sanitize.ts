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
