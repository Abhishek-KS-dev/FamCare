/**
 * Dataset matching service for multi-item Quick Text grocery parsing.
 * Matches parsed grocery items concurrently (bounded concurrency) against local IFCT 2017 /
 * prepared Indian dishes (`searchIFCT`) and Open Food Facts (`searchOpenFoodFactsProducts`),
 * ranking top candidates, returning up to 3 alternatives, and flagging low-confidence or
 * unmatched items with `needsReview: true` without ever inventing nutrition values.
 */
import type {
  ProductData,
  QuickParseItem,
  QuickParseMatchCandidate,
} from '../types.ts';
import { searchIFCT, type IFCTSearchResult, type SearchIFCTOptions } from './ifct.ts';
import { searchOpenFoodFactsProducts } from './openFoodFacts.ts';

export const QUICK_PARSE_MATCH_THRESHOLD = 0.65;
export const QUICK_PARSE_MIN_CONFIDENCE = 0.35;
export const QUICK_PARSE_CONCURRENCY = 4;

export interface MatchQuickParseDependencies {
  searchIfctFn?: (query: string, limit?: number, options?: SearchIFCTOptions) => IFCTSearchResult[];
  searchOffFn?: (
    query: string,
    options?: { categoryTag?: string | null; pageSize?: number }
  ) => Promise<{ products: ProductData[]; queryUsed: string; error?: string }>;
  concurrency?: number;
  threshold?: number;
}

/**
 * Normalizes a food label into meaningful lowercase alphanumeric search tokens.
 *
 * @param text - Food or brand name text.
 * @returns Token list excluding 1-char noise.
 */
function tokenizeForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Computes lexical token overlap between the query and a candidate's searchable text.
 *
 * @param queryTokens - Tokens from the parsed item name.
 * @param candidateText - Lowercased product + brand (+ alias) text.
 * @returns Ratio between `0` and `1`.
 */
function computeTokenOverlap(queryTokens: string[], candidateText: string): number {
  if (queryTokens.length === 0) return 0;
  const lower = candidateText.toLowerCase();
  let matched = 0;
  for (const token of queryTokens) {
    if (lower.includes(token)) {
      matched++;
    }
  }
  return matched / queryTokens.length;
}

/**
 * Converts a Fuse.js `IFCTSearchResult` into a normalized `0..1` match confidence score.
 *
 * @param result - Search hit from `searchIFCT`.
 * @param query - Cleaned item name searched.
 * @returns Confidence score rounded to 2 decimals.
 */
function scoreIfctCandidate(result: IFCTSearchResult, query: string): number {
  const qLower = query.trim().toLowerCase();
  const nameLower = result.product.name.toLowerCase();
  const aliasLowers = (result.item.aliases || []).map((a) => a.toLowerCase());
  const queryTokens = tokenizeForMatch(qLower);

  // Exact match on food name or one of its regional aliases gets top confidence.
  if (nameLower === qLower || aliasLowers.includes(qLower)) {
    return result.item.reliability === 'low' ? 0.88 : 0.96;
  }

  // Fuse score is 0 for perfect match and increases toward 0.45 cutoff.
  const fuseScore = typeof result.score === 'number' ? result.score : 0.25;
  let confidence = Math.max(0.2, Math.min(0.95, 1 - fuseScore * 1.1));

  const candidateCorpus = [nameLower, ...aliasLowers].join(' ');
  const overlap = computeTokenOverlap(queryTokens, candidateCorpus);
  if (overlap === 1) {
    confidence = Math.max(confidence, 0.84);
  } else if (overlap > 0) {
    confidence = confidence * 0.7 + overlap * 0.28;
  } else {
    confidence *= 0.65;
  }

  if (result.item.reliability === 'low') {
    confidence -= 0.1;
  }
  if (result.product.source === 'prepared_dish_db') {
    confidence -= 0.03;
  }

  return Math.max(0, Math.min(0.98, Math.round(confidence * 100) / 100));
}

/**
 * Scores an Open Food Facts `ProductData` candidate against the parsed grocery item name.
 *
 * @param product - Normalized product returned by Open Food Facts search.
 * @param query - Cleaned item name searched.
 * @param isPackagedLikely - Whether rule parsing flagged this item as packaged/branded.
 * @returns Confidence score rounded to 2 decimals.
 */
function scoreOffCandidate(product: ProductData, query: string, isPackagedLikely: boolean): number {
  const qLower = query.trim().toLowerCase();
  const nameLower = product.name.toLowerCase();
  const brandLower = (product.brand || '').toLowerCase();
  const combined = `${brandLower} ${nameLower}`.trim();
  const queryTokens = tokenizeForMatch(qLower);

  let confidence = 0.25;

  if (nameLower === qLower || combined === qLower) {
    confidence = 0.94;
  } else {
    const overlap = computeTokenOverlap(queryTokens, combined);
    if (overlap === 1) {
      // Penalize very long product names slightly when short staples also match
      const extraWordsPenalty = Math.min(0.12, Math.max(0, tokenizeForMatch(combined).length - queryTokens.length) * 0.02);
      confidence = 0.88 - extraWordsPenalty;
    } else if (overlap > 0) {
      confidence = 0.38 + overlap * 0.36;
    } else {
      confidence = 0.2;
    }
  }

  if (isPackagedLikely && confidence >= 0.45) {
    confidence += 0.04;
  }
  if (product.ingredientsText && product.nutriments.energyKcal !== null) {
    confidence += 0.03;
  }

  return Math.max(0, Math.min(0.97, Math.round(confidence * 100) / 100));
}

/**
 * Runs an async mapper over `items` with a bounded worker pool so concurrent OFF lookups stay safe.
 *
 * @param items - Input items to process.
 * @param concurrency - Maximum simultaneous tasks.
 * @param mapper - Async worker invoked per item.
 * @returns Mapped results in original order.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  async function worker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await mapper(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/**
 * Matches a single parsed grocery item against IFCT 2017 / Indian dishes first, then
 * Open Food Facts when packaged or no confident IFCT match exists, selecting the top match
 * plus up to 3 alternatives.
 *
 * @param item - Parsed rule item from `splitAndParseGroceryList`.
 * @param deps - Matching dependencies (overridable in unit tests).
 * @param threshold - Confidence cutoff below which `needsReview` is set to `true`.
 * @returns Updated `QuickParseItem` with `match`, `alternatives`, and `needsReview`.
 */
async function matchSingleItem(
  item: QuickParseItem,
  deps: Required<Pick<MatchQuickParseDependencies, 'searchIfctFn' | 'searchOffFn'>>,
  threshold: number
): Promise<QuickParseItem> {
  // Always match datasets using the standardized English food name (preserving rawText & original name for UI display).
  const query = (item.parsed.englishName || item.parsed.name).trim();
  if (query.length < 2) {
    return {
      ...item,
      match: { source: 'none', product: null, confidence: 0 },
      alternatives: [],
      needsReview: true,
    };
  }

  const ifctHits = deps.searchIfctFn(query, 5);
  const ifctCandidates: QuickParseMatchCandidate[] = ifctHits.map((hit) => ({
    source: hit.product.source === 'prepared_dish_db' ? 'prepared_dish_db' : 'ifct_2017',
    product: hit.product,
    confidence: scoreIfctCandidate(hit, query),
  }));

  const bestIfctConfidence = ifctCandidates.reduce((max, c) => Math.max(max, c.confidence), 0);

  let offCandidates: QuickParseMatchCandidate[] = [];
  // Query Open Food Facts when the item looks packaged OR when local IFCT lacked a confident hit.
  if (item.parsed.isPackagedLikely || bestIfctConfidence < 0.7) {
    try {
      const offResult = await deps.searchOffFn(query, { pageSize: 5 });
      offCandidates = (offResult.products || []).map((product) => ({
        source: 'open_food_facts',
        product,
        confidence: scoreOffCandidate(product, query, item.parsed.isPackagedLikely),
      }));
    } catch (err) {
      console.error('Quick-parse Open Food Facts search error:', err);
      offCandidates = [];
    }
  }

  const combinedCandidates = [...ifctCandidates, ...offCandidates]
    .filter((candidate) => candidate.confidence >= QUICK_PARSE_MIN_CONFIDENCE)
    .sort((a, b) => {
      // Packaged items prefer Open Food Facts over generic IFCT matches on close scores.
      const aScore = a.confidence + (item.parsed.isPackagedLikely && a.source === 'open_food_facts' ? 0.12 : 0);
      const bScore = b.confidence + (item.parsed.isPackagedLikely && b.source === 'open_food_facts' ? 0.12 : 0);
      return bScore - aScore;
    });

  // Deduplicate by candidate source + product ID
  const seenKeys = new Set<string>();
  const uniqueCandidates: QuickParseMatchCandidate[] = [];
  for (const candidate of combinedCandidates) {
    const key = `${candidate.source}:${candidate.product.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    uniqueCandidates.push(candidate);
  }

  if (uniqueCandidates.length === 0) {
    return {
      ...item,
      match: {
        source: 'none',
        product: null,
        confidence: 0,
      },
      alternatives: [],
      needsReview: true,
    };
  }

  const [best, ...rest] = uniqueCandidates;
  return {
    ...item,
    match: {
      source: best.source,
      product: best.product,
      confidence: best.confidence,
    },
    alternatives: rest.slice(0, 3),
    // Highlight low-confidence matches or uncertain speech/translation parses for user review.
    needsReview: best.confidence < threshold || item.parsed.confidence < 0.7,
  };
}

/**
 * Populates dataset matches (`ifct_2017`, `prepared_dish_db`, `open_food_facts`, or `'none'`)
 * and up to 3 alternatives per parsed Quick Text item using bounded concurrency.
 *
 * @param items - Parsed items produced by `splitAndParseGroceryList` (and optional Gemini merge).
 * @param deps - Optional dependency overrides for unit tests (e.g. mock Open Food Facts).
 * @returns Enriched `QuickParseItem[]` with match confidence and `needsReview` flags.
 */
export async function matchQuickParseItems(
  items: QuickParseItem[],
  deps: MatchQuickParseDependencies = {}
): Promise<QuickParseItem[]> {
  const searchIfctFn = deps.searchIfctFn ?? searchIFCT;
  const searchOffFn = deps.searchOffFn ?? searchOpenFoodFactsProducts;
  const concurrency = deps.concurrency ?? QUICK_PARSE_CONCURRENCY;
  const threshold = deps.threshold ?? QUICK_PARSE_MATCH_THRESHOLD;

  return mapWithConcurrency(items, concurrency, (item) =>
    matchSingleItem(item, { searchIfctFn, searchOffFn }, threshold)
  );
}
