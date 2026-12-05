/**
 * Local Indian food nutrition search service powered by Fuse.js fuzzy matching over the
 * IFCT 2017 raw ingredients dataset and the prepared Indian dishes dataset.
 * Connected to `server/routes/api.ts` (`/products/ifct-search`) and `foodIntelligenceAgent.ts`.
 */
import Fuse, { type IFuseOptions } from 'fuse.js';
import ifctDataRaw from '../data/ifct2017.json' with { type: 'json' };
import indianDishesRaw from '../data/indianDishes.json' with { type: 'json' };
import type { ProductData, ProductNutriments } from '../types.ts';

export interface IFCTFoodItem {
  id: string;
  name: string;
  aliases: string[];
  group: string;
  dataset?: 'ifct_2017' | 'indian_dishes' | string;
  preparation?: string;
  reliability?: 'ok' | 'low';
  reliabilityFlags?: string[];
  per100g: {
    energyKcal: number | null;
    carbohydrates: number | null;
    sugars: number | null;
    protein: number | null;
    fat: number | null;
    saturatedFat: number | null;
    sodium: number | null; // in grams per 100g
    fiber: number | null;
  };
}

export interface IFCTSearchResult {
  item: IFCTFoodItem;
  score: number; // Fuse.js score (0 = perfect match, 1 = mismatch)
  product: ProductData;
}

export interface SearchIFCTOptions {
  datasets?: string[];
  excludeLowReliability?: boolean;
}

// Tag every ifct2017 item with dataset 'ifct_2017' and reliability 'ok' at load time
const ifctItems: IFCTFoodItem[] = (ifctDataRaw as IFCTFoodItem[]).map((item) => ({
  ...item,
  dataset: 'ifct_2017',
  reliability: 'ok',
  reliabilityFlags: item.reliabilityFlags || [],
}));

const dishesItems: IFCTFoodItem[] = indianDishesRaw as IFCTFoodItem[];

const combinedItems: IFCTFoodItem[] = [...ifctItems, ...dishesItems];

// Fuzzy search configuration: threshold 0.45 balances typo tolerance against false matches;
// product name is weighted 60% and regional aliases (e.g. "bhindi" -> "okra") 40%.
const fuseOptions: IFuseOptions<IFCTFoodItem> = {
  includeScore: true,
  threshold: 0.45,
  ignoreLocation: true,
  keys: [
    { name: 'name', weight: 0.6 },
    { name: 'aliases', weight: 0.4 },
  ],
};

const fuse = new Fuse(combinedItems, fuseOptions);

/**
 * Converts an IFCT 2017 or prepared Indian dish entry into FamCare's unified `ProductData`
 * format, computing salt from sodium and listing any missing nutrient fields.
 *
 * @param item - Raw food entry from `ifct2017.json` or `indianDishes.json`.
 * @returns Normalized `ProductData` object with `source` set to `'ifct_2017'` or `'prepared_dish_db'`.
 */
export function convertIFCTItemToProduct(item: IFCTFoodItem): ProductData {
  const isDish = item.dataset !== 'ifct_2017';
  const brand = isDish ? 'Indian dishes dataset' : 'IFCT 2017';
  const source: ProductData['source'] = isDish ? 'prepared_dish_db' : 'ifct_2017';

  const nutriments: ProductNutriments = {
    energyKcal: item.per100g.energyKcal,
    carbohydrates: item.per100g.carbohydrates,
    sugars: item.per100g.sugars,
    protein: item.per100g.protein,
    fat: item.per100g.fat,
    saturatedFat: item.per100g.saturatedFat,
    sodium: item.per100g.sodium,
    // Convert sodium (g) to salt equivalent (g) using standard 2.5x nutritional factor
    salt: item.per100g.sodium !== null ? Math.round(item.per100g.sodium * 2.5 * 1000) / 1000 : null,
    fiber: item.per100g.fiber,
  };

  const missingFields: string[] = [];
  if (nutriments.energyKcal === null) missingFields.push('Energy (kcal)');
  if (nutriments.sugars === null) missingFields.push('Sugars');
  if (nutriments.protein === null) missingFields.push('Protein');
  if (nutriments.fat === null) missingFields.push('Total Fat');
  if (nutriments.saturatedFat === null) missingFields.push('Saturated Fat');
  if (nutriments.carbohydrates === null) missingFields.push('Carbohydrates');
  if (nutriments.sodium === null) missingFields.push('Sodium');
  if (nutriments.fiber === null) missingFields.push('Fiber');

  return {
    id: `${isDish ? 'indb' : 'ifct'}-${item.id}`,
    barcode: null,
    name: item.name,
    brand,
    category: item.group,
    categoriesTags: [item.group.toLowerCase()],
    ingredientsText: item.name,
    allergensTags: [],
    additivesTags: [],
    nutriScore: null,
    imageUrl: null,
    quantity: '100 g',
    nutriments,
    source,
    missingFields,
  };
}

/**
 * Fuzzy-searches both IFCT 2017 (raw foods) and the prepared Indian dishes dataset by
 * food name and aliases, applies optional dataset/reliability filters, penalizes prepared
 * dishes by +0.05 in score sorting so raw IFCT entries win near-ties, and returns top matches.
 *
 * @param query - Search string typed by the user or detected from natural-language entry.
 * @param limit - Maximum number of results returned per dataset (defaults to 5).
 * @param options - Optional filter restricting datasets or hiding `'low'` reliability entries.
 * @returns Combined list of matches (IFCT 2017 items first, then prepared dishes), or `[]` if query < 2 chars.
 */
export function searchIFCT(
  query: string,
  limit = 5,
  options?: SearchIFCTOptions
): IFCTSearchResult[] {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  const rawResults = fuse.search(trimmed);

  // Filter results by options
  const filtered = rawResults.filter((r) => {
    const item = r.item;
    const itemDataset = item.dataset || 'ifct_2017';

    if (options?.datasets && options.datasets.length > 0) {
      const allowedDatasets = options.datasets;
      // Allow matching if explicit dataset matches or if checking 'indian_dishes' for any dish dataset
      const matchesDataset = allowedDatasets.some((ds) => {
        if (ds === itemDataset) return true;
        if (ds === 'indian_dishes' && itemDataset !== 'ifct_2017') return true;
        return false;
      });
      if (!matchesDataset) return false;
    }

    if (options?.excludeLowReliability && item.reliability === 'low') {
      return false;
    }

    return true;
  });

  // Separate into IFCT items and prepared dish items
  const ifctResults: IFCTSearchResult[] = [];
  const dishResults: { item: IFCTFoodItem; rawScore: number; sortScore: number }[] = [];

  for (const r of filtered) {
    const rawScore = r.score ?? 0;
    const isDish = r.item.dataset !== 'ifct_2017';

    if (!isDish) {
      ifctResults.push({
        item: r.item,
        score: rawScore,
        product: convertIFCTItemToProduct(r.item),
      });
    } else {
      // Add +0.05 ranking penalty for prepared dish items
      dishResults.push({
        item: r.item,
        rawScore,
        sortScore: rawScore + 0.05,
      });
    }
  }

  // Sort IFCT results by rawScore (ascending: 0 is best)
  ifctResults.sort((a, b) => a.score - b.score);

  // Sort dish results by adjusted sortScore
  dishResults.sort((a, b) => a.sortScore - b.sortScore);

  const topIfct = ifctResults.slice(0, limit);
  const topDishes: IFCTSearchResult[] = dishResults.slice(0, limit).map((d) => ({
    item: d.item,
    score: d.rawScore,
    product: convertIFCTItemToProduct(d.item),
  }));

  // Return up to `limit` per dataset, IFCT items first
  return [...topIfct, ...topDishes];
}
