/**
 * Shared alternative-product search and multi-stage fallback pipeline used by both the
 * `recommend_alternatives` agent tool and `POST /api/agent/alternatives`.
 * Handles unpackaged/Indian foods by falling back from category-filtered Open Food Facts
 * searches to product-name keywords, broader category terms, and the local IFCT/dishes dataset.
 */
import type { AlternativeSearchResult, FamilyMemberRecord, ProductData } from '../types.ts';
import { deriveAlternativeSearchTerms, evaluateAlternativeCandidates } from './deterministicRules.ts';
import { convertIFCTItemToProduct, searchIFCT } from './ifct.ts';
import { searchOpenFoodFactsProducts } from './openFoodFacts.ts';

const BROAD_UNPACKAGED_CATEGORIES = new Set([
  'other unpackaged food',
  'uncategorized',
  'other',
  'general',
  'fresh foods',
  'unpackaged',
]);

export interface AlternativeSearchOptions {
  customQuery?: string;
  relaxHealthComparison?: boolean;
  ignoreProfileFilters?: boolean;
  pageSize?: number;
  searchOffFn?: typeof searchOpenFoodFactsProducts;
  searchIfctFn?: typeof searchIFCT;
}

function isUnpackagedOrIndianSource(source: ProductData['source']): boolean {
  return source === 'manual_entry' || source === 'ifct_2017' || source === 'prepared_dish_db';
}

function isBroadCategory(category: string | null | undefined): boolean {
  if (!category || !category.trim()) return true;
  return BROAD_UNPACKAGED_CATEGORIES.has(category.trim().toLowerCase());
}

function deriveBroadCategoryTerm(category: string | null | undefined): string | null {
  if (!category || isBroadCategory(category)) return null;
  const cleaned = category
    .replace(/^en:/i, '')
    .replace(/[^\w\s]/g, ' ')
    .trim()
    .toLowerCase();
  const tokens = cleaned.split(/\s+/).filter((w) => w.length >= 3 && w !== 'and' && w !== 'foods');
  return tokens[0] ?? null;
}

function mergeUniqueProducts(existing: ProductData[], incoming: ProductData[]): ProductData[] {
  const seenKeys = new Set<string>();
  const merged: ProductData[] = [];

  for (const item of [...existing, ...incoming]) {
    const key = item.barcode
      ? `b:${item.barcode}`
      : `n:${item.name.trim().toLowerCase()}|${item.source}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push(item);
  }
  return merged;
}

/**
 * Searches Open Food Facts (with keyword and broader-category fallbacks) plus the local
 * IFCT/Indian dishes dataset for unpackaged/Indian foods, evaluates candidates deterministically,
 * and logs non-sensitive pipeline telemetry.
 *
 * @param product - Base product being replaced.
 * @param members - Authorized family members to screen against (empty when `ignoreProfileFilters` is true).
 * @param options - Optional custom query, relaxation flags, and testable search overrides.
 * @returns Evaluated `AlternativeSearchResult` and optional upstream error string.
 */
export async function findAndEvaluateAlternatives(
  product: ProductData,
  members: FamilyMemberRecord[],
  options: AlternativeSearchOptions = {}
): Promise<{ alternatives: AlternativeSearchResult; error: string | null }> {
  const searchOff = options.searchOffFn ?? searchOpenFoodFactsProducts;
  const runIfctSearch = options.searchIfctFn ?? searchIFCT;
  const pageSize = options.pageSize ?? 24;
  const customQuery = options.customQuery?.trim() ?? '';
  const primaryQuery = customQuery.length >= 2 ? customQuery : deriveAlternativeSearchTerms(product);
  const unpackaged = isUnpackagedOrIndianSource(product.source);
  const useCategoryTag = !unpackaged && !customQuery && !isBroadCategory(product.category);

  const queriesTried: string[] = [];
  let rawCandidatesReturned = 0;
  let lastError: string | null = null;
  let merged: ProductData[] = [];

  // 1. Primary Open Food Facts search
  if (primaryQuery) {
    queriesTried.push(useCategoryTag ? `${primaryQuery} [cat:${product.category}]` : primaryQuery);
    const primaryRes = await searchOff(primaryQuery, {
      categoryTag: useCategoryTag ? product.category : null,
      pageSize,
    });
    rawCandidatesReturned += primaryRes.products.length;
    if (primaryRes.error && primaryRes.products.length === 0) {
      lastError = primaryRes.error;
    }
    merged = mergeUniqueProducts(merged, primaryRes.products);
  }

  // 2. Fallback to product-name keywords without categoryTag if results are sparse
  if (merged.length < 5) {
    const keywordQuery = deriveAlternativeSearchTerms({ ...product, source: 'manual_entry' });
    if (keywordQuery && (keywordQuery !== primaryQuery || useCategoryTag)) {
      queriesTried.push(keywordQuery);
      const kwRes = await searchOff(keywordQuery, { categoryTag: null, pageSize });
      rawCandidatesReturned += kwRes.products.length;
      if (kwRes.error && kwRes.products.length === 0 && !lastError) {
        lastError = kwRes.error;
      }
      merged = mergeUniqueProducts(merged, kwRes.products);
    }
  }

  // 3. Fallback to broader category term if still sparse
  if (merged.length < 5) {
    const broadTerm = deriveBroadCategoryTerm(product.category);
    if (broadTerm && broadTerm !== primaryQuery.toLowerCase()) {
      queriesTried.push(broadTerm);
      const broadRes = await searchOff(broadTerm, { categoryTag: null, pageSize });
      rawCandidatesReturned += broadRes.products.length;
      merged = mergeUniqueProducts(merged, broadRes.products);
    }
  }

  // 4. For unpackaged / Indian foods (or sparse OFF hits), also pull IFCT / Indian dishes for comparison
  if (unpackaged || merged.length < 6) {
    const ifctHits = runIfctSearch(primaryQuery || product.name, 8);
    const ifctProducts = ifctHits.map((r) => convertIFCTItemToProduct(r.item));
    rawCandidatesReturned += ifctProducts.length;
    merged = mergeUniqueProducts(merged, ifctProducts);
  }

  const effectiveQueryUsed = customQuery.length >= 2 ? customQuery : primaryQuery;
  const alternatives = evaluateAlternativeCandidates(
    product,
    merged,
    members,
    effectiveQueryUsed,
    {
      relaxHealthComparison: options.relaxHealthComparison,
      ignoreProfileFilters: options.ignoreProfileFilters,
    }
  );

  // Server-side debug telemetry (strictly zero member names or health data)
  console.log('[FamCare Alternatives Debug]', {
    queryUsed: alternatives.queryUsed,
    queriesTried,
    rawCandidatesReturned,
    candidatesEvaluated: alternatives.candidatesEvaluated,
    excludedDueToConflict: alternatives.excludedDueToConflict,
    excludedNotHealthier: alternatives.excludedNotHealthier,
    flaggedIncompleteIngredients: alternatives.flaggedIncompleteIngredients,
    finalRecommendedCount: alternatives.recommendations.length,
    relaxHealthComparison: Boolean(options.relaxHealthComparison),
    ignoreProfileFilters: Boolean(options.ignoreProfileFilters),
  });

  return {
    alternatives,
    error: merged.length === 0 ? lastError : null,
  };
}
