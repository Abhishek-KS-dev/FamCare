/**
 * Formatting helpers and Chart.js global registration used across dashboard, budget,
 * purchase history, and analysis components.
 */
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js';

import type { ProductSource } from '../services/api.ts';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
);

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  INR: '₹',
  CAD: 'CA$',
  AUD: 'A$',
};

/**
 * Formats a numeric currency value with its symbol (e.g. `$12.50` or `-$4.00`),
 * returning `'Unavailable'` when the amount is null, undefined, or non-finite.
 *
 * @param amount - Monetary value to format.
 * @param currency - ISO currency code such as `'USD'`, `'EUR'`, or `'INR'` (defaults to `'USD'`).
 * @returns Formatted currency string with 2 decimal places.
 */
export function formatCurrency(amount: number | null | undefined, currency = 'USD'): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return 'Unavailable';
  }
  const sym = CURRENCY_SYMBOLS[currency.toUpperCase()] || `${currency} `;
  const sign = amount < 0 ? '-' : '';
  return `${sign}${sym}${Math.abs(amount).toFixed(2)}`;
}

/**
 * Converts an ISO timestamp string into a short readable date (e.g. `"Dec 5, 2026"`).
 *
 * @param iso - ISO-8601 date string.
 * @returns Short formatted date string, or the original string if unparseable.
 */
export function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Returns the current local calendar month formatted as `YYYY-MM` for budget queries.
 *
 * @returns Current month key string (e.g. `"2026-12"`).
 */
export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Translates an internal `ProductSource` enum tag into a user-facing label shown in reports and tables.
 *
 * @param source - Origin identifier (`open_food_facts`, `ocr_verified`, `manual_entry`, `ifct_2017`, `prepared_dish_db`).
 * @returns Human-readable data source label.
 */
export function formatSourceLabel(source: ProductSource): string {
  switch (source) {
    case 'open_food_facts':
      return 'Open Food Facts';
    case 'ocr_verified':
      return 'OCR Label (User Verified)';
    case 'manual_entry':
      return 'Manual Entry (Unverified)';
    case 'ifct_2017':
      return 'IFCT 2017 (Raw Unpackaged)';
    case 'prepared_dish_db':
      return 'Indian Prepared Dishes';
  }
}
