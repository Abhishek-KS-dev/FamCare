/**
 * Normalizes and validates client-submitted product objects (from OCR, manual entry,
 * alternatives, or comparison) and provides shared salt/sodium and missing-field helpers.
 * Called by `agent.routes.ts`, `openFoodFacts.ts`, and `agent/toolExecutor.ts`; depends on `sanitize.ts` and `types.ts`.
 */
import type { ProductData, ProductNutriments } from '../types.ts';
import { sanitizeOptionalNumber, sanitizeString, sanitizeStringArray } from './sanitize.ts';

/**
 * Derives missing sodium or salt using the standard dietary ratio (`salt = sodium * 2.5`)
 * when only one of the two fields is provided.
 *
 * @param nutriments - Per-100g nutrition values object (mutated in place).
 */
export function reconcileSaltSodium(nutriments: Pick<ProductNutriments, 'sodium' | 'salt'>): void {
  if (nutriments.sodium === null && nutriments.salt !== null) {
    nutriments.sodium = Math.round((nutriments.salt / 2.5) * 1000) / 1000;
  } else if (nutriments.salt === null && nutriments.sodium !== null) {
    nutriments.salt = Math.round(nutriments.sodium * 2.5 * 1000) / 1000;
  }
}

/**
 * Lists human-readable missing product and per-100g nutrient fields so warnings remain transparent.
 *
 * @param nutriments - Per-100g nutrition values.
 * @param hasIngredientsText - Whether an ingredients string is present.
 * @param brand - Optional product brand string.
 * @param source - Product data source identifier.
 * @returns Ordered list of missing field labels.
 */
export function computeMissingFields(
  nutriments: ProductNutriments,
  hasIngredientsText: boolean,
  brand: string | null | undefined,
  source: string
): string[] {
  const missingFields: string[] = [];
  if (!brand && source !== 'manual_entry') missingFields.push('Brand');
  if (!hasIngredientsText) missingFields.push('Ingredients List');
  if (nutriments.energyKcal === null) missingFields.push('Energy (kcal)');
  if (nutriments.sugars === null) missingFields.push('Sugars');
  if (nutriments.protein === null) missingFields.push('Protein');
  if (nutriments.fat === null) missingFields.push('Total Fat');
  if (nutriments.saturatedFat === null) missingFields.push('Saturated Fat');
  if (nutriments.carbohydrates === null) missingFields.push('Carbohydrates');
  if (nutriments.sodium === null) missingFields.push('Sodium');
  if (nutriments.fiber === null) missingFields.push('Fiber');
  return missingFields;
}

/**
 * Sanitizes a client-submitted product object (from OCR verification, manual entry, or comparison)
 * into a server-validated `ProductData` record, deriving salt/sodium equivalents and listing missing fields.
 *
 * @param body - Raw JSON object sent from the frontend.
 * @param source - Verified data origin tag (`ocr_verified`, `manual_entry`, `open_food_facts`, etc.).
 * @returns Normalized `ProductData`, or `null` if the required product name is empty.
 */
export function buildProductFromClientPayload(
  body: Record<string, unknown>,
  source: 'ocr_verified' | 'manual_entry' | 'open_food_facts' | 'ifct_2017' | 'prepared_dish_db'
): ProductData | null {
  const name = sanitizeString(body.name, 160);
  if (!name) return null;

  const rawNutriments =
    body.nutriments && typeof body.nutriments === 'object'
      ? (body.nutriments as Record<string, unknown>)
      : {};

  const nutriments: ProductNutriments = {
    energyKcal: sanitizeOptionalNumber(rawNutriments.energyKcal, 0, 10000),
    carbohydrates: sanitizeOptionalNumber(rawNutriments.carbohydrates, 0, 1000),
    sugars: sanitizeOptionalNumber(rawNutriments.sugars, 0, 1000),
    protein: sanitizeOptionalNumber(rawNutriments.protein, 0, 1000),
    fat: sanitizeOptionalNumber(rawNutriments.fat, 0, 1000),
    saturatedFat: sanitizeOptionalNumber(rawNutriments.saturatedFat, 0, 1000),
    sodium: sanitizeOptionalNumber(rawNutriments.sodium, 0, 1000),
    salt: sanitizeOptionalNumber(rawNutriments.salt, 0, 1000),
    fiber: sanitizeOptionalNumber(rawNutriments.fiber, 0, 1000),
  };

  reconcileSaltSodium(nutriments);

  const brand = sanitizeString(body.brand, 120) || null;
  const category = sanitizeString(body.category, 120) || null;
  const ingredientsText = sanitizeString(body.ingredientsText, 4000) || null;
  const barcodeRaw = sanitizeString(body.barcode, 24);
  const barcode = /^[0-9]{4,20}$/.test(barcodeRaw) ? barcodeRaw : null;
  const allergensTags = sanitizeStringArray(body.allergensTags, 25, 50).map((a) => a.toLowerCase());
  const additivesTags = sanitizeStringArray(body.additivesTags, 30, 20).map((a) => a.toUpperCase());
  const nutriScoreRaw = sanitizeString(body.nutriScore, 2).toUpperCase();
  const nutriScore = ['A', 'B', 'C', 'D', 'E'].includes(nutriScoreRaw) ? nutriScoreRaw : null;
  const userPrice = sanitizeOptionalNumber(body.userPrice, 0, 100000);

  let imageUrl: string | null = null;
  if (typeof body.imageUrl === 'string' && body.imageUrl.trim()) {
    try {
      const u = new URL(body.imageUrl.trim());
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        imageUrl = u.toString();
      }
    } catch {
      imageUrl = null;
    }
  }

  const missingFields = computeMissingFields(nutriments, Boolean(ingredientsText), brand, source);

  return {
    id: sanitizeString(body.id, 60) || `${source}-${Date.now()}`,
    barcode,
    name,
    brand,
    category,
    categoriesTags: category ? [category.toLowerCase()] : [],
    ingredientsText,
    allergensTags,
    additivesTags,
    nutriScore,
    imageUrl,
    quantity: sanitizeString(body.quantity, 40) || null,
    nutriments,
    source,
    verifiedByUser: source === 'ocr_verified' ? Boolean(body.verifiedByUser) : undefined,
    selectedFromDropdown: source === 'manual_entry' && Boolean(body.selectedFromDropdown) ? true : undefined,
    userPrice,
    missingFields,
    offUrl: source === 'open_food_facts' && barcode ? `https://world.openfoodfacts.org/product/${barcode}` : null,
  };
}
