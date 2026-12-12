/**
 * Shared navigation type (`NavSection`) and display helper functions (`getGreeting`, `getInitials`)
 * used across the Overview dashboard components and `src/App.tsx`.
 * Contains no external runtime or API dependencies.
 */

export type NavSection =
  | 'overview'
  | 'scan'
  | 'ocr'
  | 'manual'
  | 'family'
  | 'analysis'
  | 'alternatives'
  | 'compare'
  | 'purchases'
  | 'budget'
  | 'settings';

/**
 * Returns a time-of-day greeting (`Good morning`, `Good afternoon`, or `Good evening`).
 *
 * @returns Greeting prefix string based on the user's local hour.
 */
export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Extracts 1–2 uppercase initials from a person's display name for circular avatars.
 *
 * @param name - Full or first name string.
 * @returns Up to 2 uppercase initials (or `'?'` if blank).
 */
export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
