/**
 * Shared presets, avatar palette tones, form state types, and tag-list helpers
 * used across the Family Health Profiles screen (`FamilyProfilesSection`, `MemberProfileCard`, `MemberProfileForm`).
 * Contains no external API or component dependencies.
 */

export const COMMON_ALLERGIES = ['Peanut', 'Tree Nuts', 'Milk', 'Egg', 'Soy', 'Wheat', 'Fish', 'Shellfish', 'Sesame'];
export const COMMON_RESTRICTIONS = ['Vegetarian', 'Vegan', 'Lactose Intolerance', 'Gluten Restriction', 'Dairy-Free', 'Halal', 'Kosher'];
export const COMMON_PREFERENCES = ['Low-Sugar', 'Low-Sodium', 'Low-Fat', 'Low-Calorie', 'High-Protein', 'High-Fiber'];

export const AVATAR_TONES = [
  'bg-teal-100 text-teal-800 border-teal-200',
  'bg-amber-100 text-amber-800 border-amber-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-sky-100 text-sky-800 border-sky-200',
  'bg-rose-100 text-rose-800 border-rose-200',
];

export interface MemberFormValues {
  name: string;
  age: string;
  allergies: string;
  dietaryRestrictions: string;
  foodsToAvoid: string;
  nutritionalPreferences: string;
  conditions: string[];
  autoAdded: Record<string, string[]>;
  notes: string;
}

export const EMPTY_MEMBER_FORM: MemberFormValues = {
  name: '',
  age: '',
  allergies: '',
  dietaryRestrictions: '',
  foodsToAvoid: '',
  nutritionalPreferences: '',
  conditions: [],
  autoAdded: {},
  notes: '',
};

/**
 * Extracts 1–2 uppercase avatar initials from a person's display name.
 *
 * @param name - Full or single-word member name.
 * @returns Up to two uppercase characters, or `'?'` if blank.
 */
export function getInitials(name: string): string {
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
export function parseCommaList(text: string): string[] {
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
export function toggleListItem(currentText: string, item: string): string {
  const list = parseCommaList(currentText);
  const exists = list.some((x) => x.toLowerCase() === item.toLowerCase());
  const next = exists
    ? list.filter((x) => x.toLowerCase() !== item.toLowerCase())
    : [...list, item];
  return next.join(', ');
}
