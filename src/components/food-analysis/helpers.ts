/**
 * Helper functions for translating technical analysis warnings (`explainWarningPlainly`) and sizing
   traffic-light nutrient progress bars (`getTrafficLightPercent`) in the Food Analysis view.
 * Called by `FoodAnalysisSection.tsx` and `NutrientTrafficLightsCard.tsx`; depends on `NutrientObservation` types.
 */
import type { NutrientObservation } from '../../services/api.ts';

/**
 * Translates technical missing-data or verification warning strings into a short,
 * plain-language explanation of what the warning means for the user.
 *
 * @param warning - Warning string from `report.missingInformationWarnings`.
 * @returns One-sentence explanation in everyday language.
 */
export function explainWarningPlainly(warning: string): string {
  const lower = warning.toLowerCase();
  if (lower.includes('not verified through open food facts') || lower.includes('manual')) {
    return 'Values were typed manually or estimated from a reference table rather than scanned from a brand barcode.';
  }
  if (lower.includes('ingredient') && (lower.includes('missing') || lower.includes('unavailable'))) {
    return 'Without a full ingredient list, allergen checks could miss hidden triggers—please check the physical label.';
  }
  if (lower.includes('nutrition') || lower.includes('nutrients') || lower.includes('missing')) {
    return 'Some nutrition numbers are not listed on file, so those bars remain marked unavailable instead of guessed.';
  }
  if (lower.includes('ocr') || lower.includes('verified')) {
    return 'Camera-read text can have typos—double-check the packaging before relying on it.';
  }
  return 'Confirm physical packaging details before serving to anyone with severe allergies.';
}

/**
 * Computes a 0–100% bar fill width for a per-100g nutrient value so traffic-light meters
 * stay proportional across energy, sugars, fats, sodium, protein, and fiber.
 *
 * @param obs - Evaluated `NutrientObservation` entry.
 * @returns Percentage width (`0` to `100`) for the meter bar.
 */
export function getTrafficLightPercent(obs: NutrientObservation): number {
  if (obs.level === 'unavailable' || obs.value === null) return 0;
  const n = obs.nutrient.toLowerCase();
  // Reference scale for visual bar width (capped at 100%)
  if (n.includes('energy') || n.includes('calorie')) return Math.min(100, Math.round((obs.value / 600) * 100));
  if (n.includes('sugar')) return Math.min(100, Math.round((obs.value / 30) * 100));
  if (n.includes('saturated')) return Math.min(100, Math.round((obs.value / 10) * 100));
  if (n.includes('fat')) return Math.min(100, Math.round((obs.value / 30) * 100));
  if (n.includes('carb')) return Math.min(100, Math.round((obs.value / 70) * 100));
  if (n.includes('sodium')) return Math.min(100, Math.round((obs.value / 1.5) * 100));
  if (n.includes('protein')) return Math.min(100, Math.round((obs.value / 25) * 100));
  if (n.includes('fiber')) return Math.min(100, Math.round((obs.value / 12) * 100));
  return obs.level === 'high' ? 85 : obs.level === 'moderate' ? 55 : 25;
}
