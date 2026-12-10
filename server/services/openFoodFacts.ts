/**
 * Integration client for the Open Food Facts (OFF) public API (`world.openfoodfacts.org`).
 * Fetches barcode product details and keyword/category search results, normalizes
 * nutrition units, flags missing fields, and provides timeout/retry/cache protection.
 * Used by `server/routes/api.ts` and `server/services/foodIntelligenceAgent.ts`.
 */
import type { ProductData, ProductNutriments } from '../types.ts';

const OFF_BASE_URL = 'https://world.openfoodfacts.org';
const OFF_USER_AGENT = 'FamCare-Academic-Project/1.0 (+https://world.openfoodfacts.org)';

interface RawOffProduct {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  categories?: string;
  categories_tags?: string[];
  ingredients_text?: string;
  ingredients_text_en?: string;
  allergens_tags?: string[];
  allergens?: string;
  additives_tags?: string[];
  nutriscore_grade?: string;
  nutrition_grades?: string;
  image_front_url?: string;
  image_url?: string;
  quantity?: string;
  nutriments?: Record<string, unknown>;
}

/**
 * Safely parses a non-negative finite number from raw Open Food Facts nutrient values,
 * rounding to 2 decimal places and returning `null` if absent or invalid.
 *
 * @param val - Raw value from Open Food Facts `nutriments` dictionary.
 * @returns Rounded non-negative number, or `null` when unavailable.
 */
function parseFiniteNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Strips language prefixes (like `en:`) and replaces hyphens with spaces on Open Food Facts tags.
 *
 * @param tag - Raw Open Food Facts tag string (e.g. `"en:tree-nuts"`).
 * @returns Human-readable tag string (e.g. `"tree nuts"`).
 */
function cleanOffTag(tag: string): string {
  return tag
    .replace(/^[a-z]{2}:/i, '')
    .replace(/-/g, ' ')
    .trim();
}

/**
 * Validates that a product image URL uses `http:` or `https:` to prevent unsafe URI schemes.
 *
 * @param raw - Unknown URL string from Open Food Facts.
 * @returns Sanitized URL string, or `null` if invalid or unsafe.
 */
function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Maps a raw Open Food Facts JSON product object into FamCare's standardized `ProductData`.
 * Step 1: Extract energy (converting kJ to kcal via `/ 4.184` if kcal is absent).
 * Step 2: Derive sodium from salt (`salt / 2.5`) or salt from sodium (`sodium * 2.5`) when one is missing.
 * Step 3: Collect categories, ingredients, allergens, additives, Nutri-Score, and record any missing fields.
 *
 * @param raw - Raw product payload returned by Open Food Facts API v2 or search.
 * @param fallbackBarcode - Barcode string used when `raw.code` is absent.
 * @returns Normalized `ProductData` object with `source: 'open_food_facts'`.
 */
export function normalizeOpenFoodFactsProduct(raw: RawOffProduct, fallbackBarcode?: string): ProductData {
  const n = raw.nutriments || {};

  // Energy: prefer energy-kcal_100g, otherwise convert kJ if present
  let energyKcal = parseFiniteNum(n['energy-kcal_100g'] ?? n['energy-kcal']);
  if (energyKcal === null) {
    // Convert kilojoules (kJ) to kilocalories (kcal) using standard 4.184 factor when kcal is missing
    const kj = parseFiniteNum(n['energy-kj_100g'] ?? n['energy_100g']);
    if (kj !== null) {
      energyKcal = Math.round((kj / 4.184) * 10) / 10;
    }
  }

  let sodium = parseFiniteNum(n['sodium_100g']);
  let salt = parseFiniteNum(n['salt_100g']);
  // Convert between salt and sodium using the standard dietary ratio (salt = sodium * 2.5)
  if (sodium === null && salt !== null) {
    sodium = Math.round((salt / 2.5) * 1000) / 1000;
  } else if (salt === null && sodium !== null) {
    salt = Math.round(sodium * 2.5 * 1000) / 1000;
  }

  const nutriments: ProductNutriments = {
    energyKcal,
    carbohydrates: parseFiniteNum(n['carbohydrates_100g']),
    sugars: parseFiniteNum(n['sugars_100g']),
    protein: parseFiniteNum(n['proteins_100g']),
    fat: parseFiniteNum(n['fat_100g']),
    saturatedFat: parseFiniteNum(n['saturated-fat_100g']),
    sodium,
    salt,
    fiber: parseFiniteNum(n['fiber_100g']),
  };

  const barcode = (raw.code || fallbackBarcode || '').trim() || null;
  const name = (raw.product_name_en || raw.product_name || '').trim() || 'Unnamed Product';
  const brand = (raw.brands || '').trim() || null;
  const categoriesList = (raw.categories || '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  const category = categoriesList[categoriesList.length - 1] || categoriesList[0] || null;
  const categoriesTags = Array.isArray(raw.categories_tags)
    ? raw.categories_tags.map(cleanOffTag).filter(Boolean)
    : [];

  const ingredientsText = (raw.ingredients_text_en || raw.ingredients_text || '').trim() || null;

  const allergensSet = new Set<string>();
  if (Array.isArray(raw.allergens_tags)) {
    for (const tag of raw.allergens_tags) {
      const cleaned = cleanOffTag(tag);
      if (cleaned) allergensSet.add(cleaned.toLowerCase());
    }
  }
  if (typeof raw.allergens === 'string' && raw.allergens.trim()) {
    for (const part of raw.allergens.split(',')) {
      const cleaned = cleanOffTag(part);
      if (cleaned) allergensSet.add(cleaned.toLowerCase());
    }
  }

  const additivesTags = Array.isArray(raw.additives_tags)
    ? raw.additives_tags.map((t) => cleanOffTag(t).toUpperCase()).filter(Boolean)
    : [];

  const rawGrade = (raw.nutriscore_grade || raw.nutrition_grades || '').trim().toLowerCase();
  const nutriScore = ['a', 'b', 'c', 'd', 'e'].includes(rawGrade) ? rawGrade.toUpperCase() : null;

  const missingFields: string[] = [];
  if (!name || name === 'Unnamed Product') missingFields.push('Product Name');
  if (!brand) missingFields.push('Brand');
  if (!ingredientsText) missingFields.push('Ingredients List');
  if (allergensSet.size === 0) missingFields.push('Declared Allergens');
  if (nutriments.energyKcal === null) missingFields.push('Energy (kcal)');
  if (nutriments.sugars === null) missingFields.push('Sugars');
  if (nutriments.protein === null) missingFields.push('Protein');
  if (nutriments.fat === null) missingFields.push('Total Fat');
  if (nutriments.saturatedFat === null) missingFields.push('Saturated Fat');
  if (nutriments.carbohydrates === null) missingFields.push('Carbohydrates');
  if (nutriments.sodium === null) missingFields.push('Sodium');
  if (nutriments.fiber === null) missingFields.push('Fiber');
  if (!nutriScore) missingFields.push('Nutri-Score');

  return {
    id: barcode ? `off-${barcode}` : `off-${Date.now()}`,
    barcode,
    name,
    brand,
    category,
    categoriesTags,
    ingredientsText,
    allergensTags: Array.from(allergensSet),
    additivesTags,
    nutriScore,
    imageUrl: sanitizeHttpsUrl(raw.image_front_url || raw.image_url),
    quantity: (raw.quantity || '').trim() || null,
    nutriments,
    source: 'open_food_facts',
    missingFields,
    offUrl: barcode ? `${OFF_BASE_URL}/product/${encodeURIComponent(barcode)}` : null,
  };
}

/**
 * Looks up a single packaged food item in Open Food Facts by numeric barcode (4–20 digits)
 * with a 12-second abort timeout.
 *
 * @param barcodeInput - Raw barcode string entered or scanned by the user.
 * @returns Result object containing `found`, normalized `product` (or `null`), and optional `error`.
 */
export async function fetchProductByBarcode(barcodeInput: string): Promise<{
  found: boolean;
  product: ProductData | null;
  error?: string;
}> {
  const barcode = barcodeInput.replace(/\s+/g, '').trim();
  if (!/^[0-9]{4,20}$/.test(barcode)) {
    return {
      found: false,
      product: null,
      error: 'Invalid barcode format. Please provide 4 to 20 numeric digits.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const url = `${OFF_BASE_URL}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code,product_name,product_name_en,brands,categories,categories_tags,ingredients_text,ingredients_text_en,allergens_tags,allergens,additives_tags,nutriscore_grade,nutrition_grades,image_front_url,image_url,quantity,nutriments`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': OFF_USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      return { found: false, product: null };
    }
    if (!res.ok) {
      return {
        found: false,
        product: null,
        error: `Open Food Facts returned status ${res.status}.`,
      };
    }

    const data = (await res.json()) as { status?: number; product?: RawOffProduct };
    if (data.status !== 1 || !data.product) {
      return { found: false, product: null };
    }

    return {
      found: true,
      product: normalizeOpenFoodFactsProduct(data.product, barcode),
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Open Food Facts request timed out.'
        : 'Unable to reach Open Food Facts right now.';
    return { found: false, product: null, error: msg };
  } finally {
    clearTimeout(timeout);
  }
}

// In-memory cache storing recent Open Food Facts search responses for 10 minutes to reduce external API latency
interface CacheEntry {
  data: { products: ProductData[]; queryUsed: string; error?: string };
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 200;

/**
 * Searches Open Food Facts by keyword query and optional category tag filter.
 * Uses a 10-minute in-memory cache, combines `search_terms` with `categories` tags when present,
 * and wraps the HTTP request in a 5-second timeout with 1 automatic retry on failure.
 *
 * @param query - Product keywords (e.g. `"oat biscuits"`).
 * @param options - Optional `categoryTag` filter and `pageSize` (clamped between 5 and 30).
 * @returns Normalized matching products, the query string used, and any non-fatal error message.
 */
export async function searchOpenFoodFactsProducts(
  query: string,
  options?: { categoryTag?: string | null; pageSize?: number }
): Promise<{ products: ProductData[]; queryUsed: string; error?: string }> {
  const cleanQuery = query.replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const pageSize = Math.min(Math.max(options?.pageSize ?? 20, 5), 30);
  const cleanCategoryTag = options?.categoryTag
    ? options.categoryTag.replace(/\s+/g, '-').toLowerCase()
    : null;

  if (!cleanQuery && !cleanCategoryTag) {
    return { products: [], queryUsed: '', error: 'Search query is empty.' };
  }

  const cacheKey = `${cleanQuery}|${cleanCategoryTag || ''}|${pageSize}`;
  const now = Date.now();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const queryUsed = cleanQuery || cleanCategoryTag || '';

  // Build params
  const params = new URLSearchParams({
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: String(pageSize),
    fields:
      'code,product_name,product_name_en,brands,categories,categories_tags,ingredients_text,ingredients_text_en,allergens_tags,allergens,additives_tags,nutriscore_grade,nutrition_grades,image_front_url,image_url,quantity,nutriments',
  });

  if (cleanQuery) {
    params.set('search_terms', cleanQuery);
  }

  // Use categoryTag together with search_terms instead of only when query is empty
  if (cleanCategoryTag) {
    params.set('tagtype_0', 'categories');
    params.set('tag_contains_0', 'contains');
    params.set('tag_0', cleanCategoryTag);
  }

  const url = `${OFF_BASE_URL}/cgi/search.pl?${params.toString()}`;

  /**
   * Executes the Open Food Facts search fetch with a 5-second timeout and recursive retry.
   *
   * @param attemptsLeft - Number of retry attempts remaining after a failed/timed-out request.
   * @returns Normalized search result object (or error payload if all attempts fail).
   */
  // Helper with 5-second timeout and 1 retry
  async function fetchWithTimeoutAndRetry(attemptsLeft: number): Promise<{ products: ProductData[]; queryUsed: string; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': OFF_USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        if (attemptsLeft > 0) {
          clearTimeout(timeout);
          return fetchWithTimeoutAndRetry(attemptsLeft - 1);
        }
        return {
          products: [],
          queryUsed,
          error: `Open Food Facts search returned status ${res.status}.`,
        };
      }

      const data = (await res.json()) as { products?: RawOffProduct[] };
      const rawList = Array.isArray(data.products) ? data.products : [];

      const normalized = rawList
        .filter((p) => (p.product_name_en || p.product_name || '').trim().length > 0)
        .map((p) => normalizeOpenFoodFactsProduct(p));

      const result = {
        products: normalized,
        queryUsed,
      };

      // Cache successful response (or non-empty results) for 10 minutes
      // Bound memory: evict the oldest entry (Map keeps insertion order) once the cap is reached.
      if (searchCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = searchCache.keys().next().value;
        if (oldestKey !== undefined) searchCache.delete(oldestKey);
      }
      searchCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });

      return result;
    } catch (err) {
      if (attemptsLeft > 0) {
        clearTimeout(timeout);
        return fetchWithTimeoutAndRetry(attemptsLeft - 1);
      }
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Open Food Facts search timed out (5s).'
          : 'Unable to reach Open Food Facts search service.';
      return { products: [], queryUsed, error: msg };
    } finally {
      clearTimeout(timeout);
    }
  }

  return fetchWithTimeoutAndRetry(1);
}
