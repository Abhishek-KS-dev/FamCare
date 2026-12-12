/**
 * Tool execution engine (`executeAgentTool`) and IFCT nutrition auto-match fallback
 * (`applyIfctFallback`) for the Central Food Intelligence Agent.
 * Preserves the privacy barrier by returning only anonymized summaries to Gemini and keeping
 * all family/purchase/budget lookups strictly scoped by `userId` and `familyId`.
 */
import crypto from 'crypto';
import { db } from '../../db/store.ts';
import type {
  AgentMemoryKind,
  PendingActionRecord,
  ProductComparisonItem,
  ProductData,
} from '../../types.ts';
import { evaluateBudgetWatch } from './proactivity.ts';
import { computeMissingFields } from '../../utils/productPayload.ts';
import { findAndEvaluateAlternatives } from '../alternativeSearch.ts';
import {
  analyzeIngredientsAndAllergens,
  analyzeNutrition,
  checkFamilyCompatibilityDeterministic,
  checkMultiMemberCompatibilityDeterministic,
  deriveAlternativeSearchTerms,
  pickWorstCompatibilityResult,
  summarizeGroupCompatibility,
} from '../deterministicRules.ts';
import { searchIFCT } from '../ifct.ts';
import { buildProductFromOcrExtraction, extractLabelFromImage } from '../ocrVision.ts';
import { fetchProductByBarcode, searchOpenFoodFactsProducts } from '../openFoodFacts.ts';
import { getSelectedMembers, type AgentExecutionState, type RunAgentAnalysisInput } from './types.ts';

/**
 * Resolves the target product for analysis/screening tools: when `taskType === 'compare_products'`
 * targets `input.comparisonProducts[productIndex]`, otherwise targets the primary `state.product`.
 */
function resolveTargetProduct(
  args: Record<string, unknown>,
  input: RunAgentAnalysisInput,
  state: AgentExecutionState
): { product: ProductData | null; comparisonIndex: number | null } {
  if (input.taskType === 'compare_products' && input.comparisonProducts && input.comparisonProducts.length > 0) {
    const rawIdx =
      typeof args.productIndex === 'number' && Number.isFinite(args.productIndex)
        ? Math.floor(args.productIndex)
        : 0;
    const idx = Math.max(0, Math.min(input.comparisonProducts.length - 1, rawIdx));
    const draft = state.comparisonDrafts[idx];
    return { product: draft?.product ?? input.comparisonProducts[idx] ?? null, comparisonIndex: idx };
  }
  return { product: state.product, comparisonIndex: null };
}

/**
 * Server-side automatic nutrition fallback for manual food entries.
 * Runs only when `taskType === 'manual_analysis'` and ALL 8 user-entered nutrition fields
 * are `null` (so user-entered numbers are never overwritten). Searches IFCT 2017 and
 * accepts the top match only when Fuse score <= 0.3, copying its per-100g nutrients.
 *
 * @param input - Agent input containing `taskType` and task options.
 * @param state - Mutable agent execution state holding the active product and tool logs.
 * @returns Nothing; updates `state.product` and `state.ifctMatchNote` in place if matched.
 */
function applyIfctFallback(input: RunAgentAnalysisInput, state: AgentExecutionState): void {
  if (input.taskType !== 'manual_analysis' || !state.product) {
    return;
  }

  const n = state.product.nutriments;
  const allNull =
    n.energyKcal === null &&
    n.sugars === null &&
    n.protein === null &&
    n.fat === null &&
    n.saturatedFat === null &&
    n.carbohydrates === null &&
    n.sodium === null &&
    n.fiber === null;

  if (!allNull) {
    return;
  }

  const startedAt = Date.now();
  const searchResults = searchIFCT(state.product.name, 1, { datasets: ['ifct_2017'] });
  const topMatch = searchResults[0];

  if (topMatch && topMatch.score <= 0.3) {
    state.product.nutriments = { ...topMatch.product.nutriments };
    state.product.missingFields = computeMissingFields(
      state.product.nutriments,
      Boolean(state.product.ingredientsText),
      state.product.brand,
      state.product.source
    );

    state.ifctMatchNote = `Nutrition values were auto-matched from IFCT 2017 ("${topMatch.item.name}", raw, per 100 g edible portion). Please confirm this matches your item.`;

    state.executionLogs.push({
      step: state.executionLogs.length + 1,
      toolName: 'ifct_nutrition_lookup',
      reason: 'Auto-match missing manual food entry nutrition from IFCT 2017 dataset',
      inputSummary: { query: state.product.name },
      outputSummary: { matched: true, item: topMatch.item.name, score: topMatch.score },
      durationMs: Math.max(1, Date.now() - startedAt),
      status: 'success',
    });
  } else {
    state.executionLogs.push({
      step: state.executionLogs.length + 1,
      toolName: 'ifct_nutrition_lookup',
      reason: 'Auto-match missing manual food entry nutrition from IFCT 2017 dataset',
      inputSummary: { query: state.product.name },
      outputSummary: { matched: false, topScore: topMatch ? topMatch.score : null },
      durationMs: Math.max(1, Date.now() - startedAt),
      status: 'warning',
    });
  }
}

/**
 * Dispatches one tool call requested by Gemini (or the deterministic workflow), updates
 * shared execution state, records a step log, and enforces the privacy barrier by returning
 * only anonymized compatibility summaries (never raw family profile data) to Gemini.
 *
 * @param toolName - Name of the declared agent tool to run.
 * @param args - Arguments supplied by Gemini or the fallback workflow.
 * @param input - Original agent request context including authorized `familyMember`, `userId`, and `familyId`.
 * @param state - Mutable execution state shared across tool invocations in one analysis run.
 * @returns JSON-serializable tool summary passed back to Gemini as a `functionResponse`.
 */
export async function executeAgentTool(
  toolName: string,
  args: Record<string, unknown>,
  input: RunAgentAnalysisInput,
  state: AgentExecutionState
): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  const reason =
    typeof args.reason === 'string' && args.reason.trim() ? args.reason.trim() : `Execute ${toolName}`;

  const recordLog = (
    status: 'success' | 'warning' | 'error',
    inputSummary: Record<string, unknown>,
    outputSummary: Record<string, unknown>
  ) => {
    state.executionLogs.push({
      step: state.executionLogs.length + 1,
      toolName,
      reason,
      inputSummary,
      outputSummary,
      durationMs: Math.max(1, Date.now() - startedAt),
      status,
    });
  };

  if (toolName === 'interpret_natural_language_entry') {
    const rawName =
      typeof args.name === 'string' && args.name.trim() ? args.name.trim() : state.product?.name || '';
    const rawCategory =
      typeof args.category === 'string' && args.category.trim()
        ? args.category.trim()
        : state.product?.category || 'Other Unpackaged Food';
    const rawQuantity =
      typeof args.quantity === 'string' && args.quantity.trim()
        ? args.quantity.trim()
        : state.product?.quantity || null;

    if (state.product) {
      state.product.name = rawName || state.product.name;
      state.product.category = rawCategory || state.product.category;
      state.product.categoriesTags = [state.product.category?.toLowerCase() || 'other unpackaged food'];
      state.product.quantity = rawQuantity;
      if (!state.product.ingredientsText || state.product.ingredientsText === state.product.name) {
        state.product.ingredientsText = state.product.name;
      }
    }
    const out = {
      interpretedName: rawName,
      interpretedCategory: rawCategory,
      interpretedQuantity: rawQuantity,
      status: 'interpreted',
    };
    recordLog('success', { rawEntryText: input.rawEntryText }, out);
    return out;
  }

  if (toolName === 'retrieve_product_info') {
    const barcode = (typeof args.barcode === 'string' ? args.barcode : input.barcode || '').trim();
    if (barcode) {
      const lookup = await fetchProductByBarcode(barcode);
      if (lookup.found && lookup.product) {
        state.product = lookup.product;
        state.productFound = true;
        const out = {
          productFound: true,
          source: 'open_food_facts',
          name: lookup.product.name,
          brand: lookup.product.brand,
          category: lookup.product.category,
          hasIngredients: Boolean(lookup.product.ingredientsText),
          hasAnyNutriments: Object.values(lookup.product.nutriments).some((v) => v !== null),
          nutriScore: lookup.product.nutriScore,
          missingFields: lookup.product.missingFields,
        };
        recordLog(lookup.product.missingFields.length > 0 ? 'warning' : 'success', { barcode }, out);
        return out;
      }

      state.productFound = false;
      const out = {
        productFound: false,
        error: lookup.error || 'Product not found in Open Food Facts database.',
        recommendedNextStep:
          'Try search_products_by_keyword, search_ifct, scan_label_image (if photo provided), or ask_user.',
      };
      recordLog('warning', { barcode }, out);
      return out;
    }

    if (state.product) {
      const out = {
        productFound: true,
        source: state.product.source,
        name: state.product.name,
        hasIngredients: Boolean(state.product.ingredientsText),
        missingFields: state.product.missingFields,
      };
      recordLog('success', { mode: state.product.source }, out);
      return out;
    }

    const out = { productFound: false, error: 'No barcode or product payload provided.' };
    recordLog('error', {}, out);
    return out;
  }

  if (toolName === 'search_products_by_keyword') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (query.length < 2) {
      const out = { error: 'Search query must be at least 2 characters.', products: [] };
      recordLog('warning', { query }, out);
      return out;
    }
    const categoryTag = typeof args.categoryTag === 'string' ? args.categoryTag.trim() || null : null;
    const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 5;
    const limit = Math.max(1, Math.min(10, Math.floor(rawLimit)));

    const searchRes = await searchOpenFoodFactsProducts(query, {
      categoryTag,
      pageSize: limit,
    });

    if (searchRes.error && searchRes.products.length === 0) {
      const out = { queryUsed: searchRes.queryUsed, count: 0, error: searchRes.error, products: [] };
      recordLog('warning', { query, categoryTag }, out);
      return out;
    }

    const topProducts = searchRes.products.slice(0, limit);
    const selectTopMatch = Boolean(args.selectTopMatchAsProduct);
    if (selectTopMatch && (input.taskType === 'chat' || !state.productFound) && topProducts.length > 0) {
      state.product = topProducts[0];
      state.productFound = true;
      // Clear stale per-product analyses so safety policy guard re-screens the newly selected product.
      state.ingredientAnalysis = null;
      state.nutritionalAnalysis = null;
      state.familyCompatibility = null;
      state.memberCompatibility = [];
      state.groupSummary = null;
      state.alternatives = null;
    }

    const out = {
      queryUsed: searchRes.queryUsed,
      count: topProducts.length,
      selectedTopMatch: selectTopMatch && topProducts.length > 0 && state.product?.id === topProducts[0].id,
      products: topProducts.map((p) => ({
        barcode: p.barcode,
        name: p.name,
        brand: p.brand,
        category: p.category,
        nutriScore: p.nutriScore,
        hasIngredients: Boolean(p.ingredientsText),
        energyKcal: p.nutriments.energyKcal,
        sugars: p.nutriments.sugars,
      })),
    };
    recordLog(topProducts.length > 0 ? 'success' : 'warning', { query, categoryTag }, out);
    return out;
  }

  if (toolName === 'search_ifct') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) {
      const out = { error: 'Query is required for IFCT search.', results: [] };
      recordLog('warning', { query }, out);
      return out;
    }
    const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 5;
    const limit = Math.max(1, Math.min(10, Math.floor(rawLimit)));
    const datasets = Array.isArray(args.datasets)
      ? args.datasets.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
      : undefined;

    const results = searchIFCT(query, limit, datasets && datasets.length > 0 ? { datasets } : {});
    const selectTopMatch = Boolean(args.selectTopMatchAsProduct);
    if (selectTopMatch && (input.taskType === 'chat' || !state.productFound) && results.length > 0) {
      state.product = results[0].product;
      state.productFound = true;
      state.ingredientAnalysis = null;
      state.nutritionalAnalysis = null;
      state.familyCompatibility = null;
      state.memberCompatibility = [];
      state.groupSummary = null;
      state.alternatives = null;
      if (results[0].item.dataset === 'ifct_2017') {
        state.ifctMatchNote = `Matched from IFCT 2017 ("${results[0].item.name}", raw, per 100 g edible portion).`;
      } else {
        state.ifctMatchNote = `Matched approximate prepared dish ("${results[0].item.name}"). Serving basis may vary.`;
      }
    }

    const out = {
      count: results.length,
      selectedTopMatch:
        selectTopMatch && results.length > 0 && state.product?.id === results[0].product.id,
      results: results.map((r) => ({
        id: r.item.id,
        name: r.item.name,
        dataset: r.item.dataset || 'ifct_2017',
        group: r.item.group,
        score: Math.round(r.score * 1000) / 1000,
        reliability: r.item.reliability || 'ok',
        per100g: r.item.per100g,
      })),
    };
    recordLog(results.length > 0 ? 'success' : 'warning', { query, datasets }, out);
    return out;
  }

  if (toolName === 'scan_label_image') {
    if (!input.labelImage || !input.labelImage.imageBase64) {
      const out = {
        available: false,
        error: 'No label photo was attached to this request.',
      };
      recordLog('warning', { hasImage: false }, out);
      return out;
    }

    const visionResult = await extractLabelFromImage({
      imageBase64: input.labelImage.imageBase64,
      mimeType: input.labelImage.mimeType,
    });

    if (visionResult.ok === false) {
      state.ocrError = { statusCode: visionResult.statusCode, error: visionResult.error };
      const out = { available: false, error: visionResult.error };
      recordLog('error', { hasImage: true }, out);
      return out;
    }

    state.ocrExtraction = visionResult.extraction;
    state.ocrError = null;
    const ocrProduct = buildProductFromOcrExtraction(visionResult.extraction);
    if (!state.product) {
      state.product = ocrProduct;
      state.productFound = true;
    } else {
      // Merge newly transcribed fields without discarding existing barcode identity.
      if (!state.product.ingredientsText && ocrProduct.ingredientsText) {
        state.product.ingredientsText = ocrProduct.ingredientsText;
      }
      if (!state.product.brand && ocrProduct.brand) {
        state.product.brand = ocrProduct.brand;
      }
      if (state.product.allergensTags.length === 0 && ocrProduct.allergensTags.length > 0) {
        state.product.allergensTags = ocrProduct.allergensTags;
      }
      if (state.product.additivesTags.length === 0 && ocrProduct.additivesTags.length > 0) {
        state.product.additivesTags = ocrProduct.additivesTags;
      }
      for (const [key, val] of Object.entries(ocrProduct.nutriments)) {
        const k = key as keyof typeof state.product.nutriments;
        if (state.product.nutriments[k] === null && val !== null) {
          state.product.nutriments[k] = val;
        }
      }
      state.product.missingFields = computeMissingFields(
        state.product.nutriments,
        Boolean(state.product.ingredientsText),
        state.product.brand,
        state.product.source
      );
    }

    const out = {
      extracted: true,
      productName: visionResult.extraction.productName,
      brand: visionResult.extraction.brand,
      hasIngredients: Boolean(visionResult.extraction.ingredientsText),
      unitBasis: visionResult.extraction.unitBasis,
      confidence: visionResult.extraction.confidence,
      unreadableParts: visionResult.extraction.unreadableParts,
      per100: visionResult.extraction.per100,
    };
    recordLog(visionResult.extraction.confidence === 'low' ? 'warning' : 'success', { hasImage: true }, out);
    return out;
  }

  if (toolName === 'get_purchase_history') {
    if (!input.userId || !input.familyId) {
      const out = { available: false, purchases: [], message: 'No household context available.' };
      recordLog('warning', {}, out);
      return out;
    }
    const queryFilter = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const categoryFilter = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 10;
    const limit = Math.max(1, Math.min(25, Math.floor(rawLimit)));

    const allPurchases = await db.purchases.listByUser(input.userId, input.familyId);
    const filtered = allPurchases.filter((p) => {
      if (queryFilter && !p.productName.toLowerCase().includes(queryFilter)) return false;
      if (categoryFilter && !p.category.toLowerCase().includes(categoryFilter)) return false;
      return true;
    });

    // Privacy invariant: omit familyMemberId and familyMemberName from LLM tool response.
    const recentPurchases = filtered.slice(0, limit).map((p) => ({
      productName: p.productName,
      brand: p.brand,
      category: p.category,
      quantity: p.quantity,
      unitPrice: p.unitPrice,
      totalPrice: p.totalPrice,
      nutriScore: p.nutriScore,
      purchasedAt: p.purchasedAt.slice(0, 10),
    }));

    const out = {
      available: true,
      totalMatching: filtered.length,
      recentPurchases,
    };
    recordLog('success', { queryFilter: queryFilter || null, categoryFilter: categoryFilter || null, limit }, out);
    return out;
  }

  if (toolName === 'get_budget_status') {
    if (!input.userId || !input.familyId) {
      const out = { available: false, message: 'No household context available.' };
      recordLog('warning', {}, out);
      return out;
    }

    const rawMonth = typeof args.month === 'string' ? args.month.trim() : undefined;
    const [budgetWatch, purchases] = await Promise.all([
      evaluateBudgetWatch(input.userId, input.familyId, rawMonth),
      db.purchases.listByUser(input.userId, input.familyId),
    ]);
    state.budgetWatch = budgetWatch;

    const monthPurchases = purchases.filter((p) => p.purchasedAt.slice(0, 7) === budgetWatch.month);
    const categoryTotals = new Map<string, number>();
    for (const p of monthPurchases) {
      const cat = p.category || 'Uncategorized';
      categoryTotals.set(cat, Math.round(((categoryTotals.get(cat) ?? 0) + p.totalPrice) * 100) / 100);
    }
    const topCategories = Array.from(categoryTotals.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    const out = {
      available: true,
      month: budgetWatch.month,
      currency: budgetWatch.currency,
      budgetLimit: budgetWatch.budgetLimit,
      totalSpent: budgetWatch.totalSpent,
      remainingBudget: budgetWatch.remainingBudget,
      projectedSpend: budgetWatch.projectedSpend,
      percentUsed: budgetWatch.percentUsed,
      warningLevel: budgetWatch.warningLevel,
      overBudget: budgetWatch.warningLevel === 'exceeded',
      budgetMessage: budgetWatch.message,
      purchaseCount: monthPurchases.length,
      topCategories,
    };
    recordLog(
      budgetWatch.warningLevel === 'exceeded' || budgetWatch.warningLevel === 'projected_over'
        ? 'warning'
        : 'success',
      { month: budgetWatch.month },
      out
    );
    return out;
  }

  if (toolName === 'analyze_ingredients_and_allergens') {
    const { product, comparisonIndex } = resolveTargetProduct(args, input, state);
    if (!product) {
      const out = { error: 'Cannot analyze ingredients because no product is loaded.' };
      recordLog('error', {}, out);
      return out;
    }
    const result = analyzeIngredientsAndAllergens(product);
    if (comparisonIndex !== null && state.comparisonDrafts[comparisonIndex]) {
      state.comparisonDrafts[comparisonIndex].ingredientAnalysis = result;
    } else {
      state.ingredientAnalysis = result;
    }
    const out = {
      productIndex: comparisonIndex,
      productName: product.name,
      ingredientsAvailable: result.ingredientsAvailable,
      ingredientCount: result.parsedIngredients.length,
      detectedAllergens: result.detectedAllergens,
      detectedAdditivesCount: result.detectedAdditives.length,
      incompleteWarning: result.incompleteWarning,
    };
    recordLog(result.ingredientsAvailable ? 'success' : 'warning', { productName: product.name, comparisonIndex }, out);
    return out;
  }

  if (toolName === 'analyze_nutrition') {
    const { product, comparisonIndex } = resolveTargetProduct(args, input, state);
    if (!product) {
      const out = { error: 'Cannot analyze nutrition because no product is loaded.' };
      recordLog('error', {}, out);
      return out;
    }
    if (comparisonIndex === null) {
      applyIfctFallback(input, state);
    }
    const result = analyzeNutrition(product);
    if (comparisonIndex !== null && state.comparisonDrafts[comparisonIndex]) {
      state.comparisonDrafts[comparisonIndex].nutritionalAnalysis = result;
    } else {
      state.nutritionalAnalysis = result;
    }
    const out = {
      productIndex: comparisonIndex,
      productName: product.name,
      hasAnyNutritionData: result.hasAnyNutritionData,
      concernsCount: result.concerns.length,
      concerns: result.concerns,
      missingNutrients: result.missingNutrients,
    };
    recordLog(
      result.hasAnyNutritionData && result.missingNutrients.length === 0 ? 'success' : 'warning',
      { productName: product.name, comparisonIndex },
      out
    );
    return out;
  }

  if (toolName === 'check_family_compatibility') {
    const { product, comparisonIndex } = resolveTargetProduct(args, input, state);
    if (!product) {
      const out = { error: 'No product loaded for compatibility check.' };
      recordLog('error', {}, out);
      return out;
    }
    const members = getSelectedMembers(input);
    if (members.length === 0) {
      const out = { checked: false, message: 'No family member selected for this analysis.' };
      recordLog('warning', { memberSelected: false }, out);
      return out;
    }

    // Runs 100% deterministically on backend in bounded parallel batches (4 members at a time).
    // PRIVACY BARRIER: Return ONLY anonymized aggregate counts and opaque member_N refs to Gemini.
    const batchResults: ReturnType<typeof checkFamilyCompatibilityDeterministic>[] = [];
    for (let i = 0; i < members.length; i += 4) {
      const chunk = members.slice(i, i + 4);
      const chunkOut = await Promise.all(
        chunk.map(async (member) => checkFamilyCompatibilityDeterministic(product, member))
      );
      batchResults.push(...chunkOut);
    }

    const severityOrder: Record<string, number> = {
      CONFLICT: 0,
      CAUTION_INCOMPLETE_DATA: 1,
      NO_KNOWN_CONFLICTS_FOUND: 2,
    };
    const memberCompatibility = [...batchResults].sort(
      (a, b) => (severityOrder[a.status] ?? 2) - (severityOrder[b.status] ?? 2)
    );
    const groupSummary = summarizeGroupCompatibility(memberCompatibility)!;
    const worstResult = pickWorstCompatibilityResult(memberCompatibility)!;

    if (comparisonIndex !== null && state.comparisonDrafts[comparisonIndex]) {
      state.comparisonDrafts[comparisonIndex].familyCompatibility = worstResult;
      state.comparisonDrafts[comparisonIndex].memberCompatibility = memberCompatibility;
      state.comparisonDrafts[comparisonIndex].groupSummary = groupSummary;
    } else {
      state.familyCompatibility = worstResult;
      state.memberCompatibility = memberCompatibility;
      state.groupSummary = groupSummary;
    }

    const anonymizedForGemini = {
      checked: true,
      productIndex: comparisonIndex,
      productName: product.name,
      totalMembersChecked: members.length,
      summaryText:
        members.length === 1
          ? `1 member checked: ${worstResult.status}`
          : `${groupSummary.conflictCount} of ${members.length} members have conflicts (${groupSummary.cautionCount} caution, ${groupSummary.clearCount} clear)`,
      status: worstResult.status,
      compatible: groupSummary.conflictCount === 0 && Boolean(product.ingredientsText),
      conflictCount: groupSummary.conflictCount,
      cautionCount: groupSummary.cautionCount,
      clearCount: groupSummary.clearCount,
      memberStatuses: memberCompatibility.map((res, idx) => ({
        memberRef: `member_${idx + 1}`,
        status: res.status,
        conflictCount: res.conflicts.length,
        conflictTypes: Array.from(new Set(res.conflicts.map((c) => c.type))),
      })),
      incompleteIngredientWarning: !product.ingredientsText,
      shouldSearchAlternatives: comparisonIndex === null && worstResult.status === 'CONFLICT',
    };

    recordLog(
      worstResult.status === 'CONFLICT' ? 'warning' : 'success',
      {
        memberRef: members.length > 1 ? 'authorized_selected_members' : 'authorized_selected_member',
        memberCount: members.length,
        comparisonIndex,
      },
      anonymizedForGemini
    );
    return anonymizedForGemini;
  }

  if (toolName === 'compute_comparison_differences') {
    const drafts = state.comparisonDrafts;
    if (drafts.length < 2) {
      const out = { error: 'At least 2 comparison products are required.' };
      recordLog('error', {}, out);
      return out;
    }

    const selectedMembers = getSelectedMembers(input);
    const finalizedItems: ProductComparisonItem[] = drafts.map((d) => ({
      product: d.product,
      ingredientAnalysis: d.ingredientAnalysis ?? analyzeIngredientsAndAllergens(d.product),
      nutritionalAnalysis: d.nutritionalAnalysis ?? analyzeNutrition(d.product),
      familyCompatibility: d.familyCompatibility,
      memberCompatibility: d.memberCompatibility ?? (d.familyCompatibility ? [d.familyCompatibility] : []),
      groupSummary: d.groupSummary ?? null,
    }));
    state.comparisonItems = finalizedItems;

    // Determine overall winner: fewest member conflicts, then fewer cautions, then best nutrition/Nutri-Score.
    const nutriGradeRank: Record<string, number> = { A: 5, B: 4, C: 3, D: 2, E: 1 };
    let winnerIndex = 0;
    const scoreItem = (it: ProductComparisonItem) => {
      const conflictCount =
        it.groupSummary?.conflictCount ?? (it.familyCompatibility?.status === 'CONFLICT' ? 1 : 0);
      const cautionCount =
        it.groupSummary?.cautionCount ??
        (it.familyCompatibility?.status === 'CAUTION_INCOMPLETE_DATA' ? 1 : 0);
      const gradeScore = it.product.nutriScore ? (nutriGradeRank[it.product.nutriScore] ?? 0) : 0;
      const concernsPenalty = it.nutritionalAnalysis.concerns.length;
      return { conflictCount, cautionCount, gradeScore, concernsPenalty };
    };

    let bestScore = scoreItem(finalizedItems[0]);
    for (let i = 1; i < finalizedItems.length; i++) {
      const cand = scoreItem(finalizedItems[i]);
      const better =
        cand.conflictCount < bestScore.conflictCount ||
        (cand.conflictCount === bestScore.conflictCount &&
          (cand.cautionCount < bestScore.cautionCount ||
            (cand.cautionCount === bestScore.cautionCount &&
              (cand.gradeScore > bestScore.gradeScore ||
                (cand.gradeScore === bestScore.gradeScore &&
                  cand.concernsPenalty < bestScore.concernsPenalty)))));
      if (better) {
        bestScore = cand;
        winnerIndex = i;
      }
    }

    const winnerProduct = finalizedItems[winnerIndex].product;
    state.comparisonWinnerIndex = winnerIndex;
    state.comparisonWinnerReason =
      selectedMembers.length > 0
        ? `Best overall match: ${winnerProduct.name} (${bestScore.conflictCount} of ${selectedMembers.length} member conflict(s), ${finalizedItems[winnerIndex].nutritionalAnalysis.concerns.length} nutrition concern(s)).`
        : `Best overall nutrition profile: ${winnerProduct.name} (${finalizedItems[winnerIndex].nutritionalAnalysis.concerns.length} nutrition concern(s)).`;

    const keyDifferences: string[] = [];
    const compareMetric = (
      label: string,
      unit: string,
      getter: (p: ProductData) => number | null,
      lowerIsBetter: boolean
    ) => {
      const valid = finalizedItems
        .map((it) => ({ name: it.product.name, val: getter(it.product) }))
        .filter((x): x is { name: string; val: number } => x.val !== null);
      if (valid.length < 2) return;
      valid.sort((a, b) => a.val - b.val);
      const lowest = valid[0];
      const highest = valid[valid.length - 1];
      if (lowest.val !== highest.val) {
        keyDifferences.push(
          lowerIsBetter
            ? `${lowest.name} has the lowest ${label} (${lowest.val}${unit}), compared to ${highest.name} (${highest.val}${unit}).`
            : `${highest.name} provides the highest ${label} (${highest.val}${unit}), compared to ${lowest.name} (${lowest.val}${unit}).`
        );
      }
    };

    compareMetric('energy', ' kcal/100g', (p) => p.nutriments.energyKcal, true);
    compareMetric('sugars', 'g/100g', (p) => p.nutriments.sugars, true);
    compareMetric('protein', 'g/100g', (p) => p.nutriments.protein, false);
    compareMetric('total fat', 'g/100g', (p) => p.nutriments.fat, true);
    compareMetric('sodium', 'g/100g', (p) => p.nutriments.sodium, true);
    compareMetric('entered price', '', (p) => p.userPrice ?? null, true);

    if (selectedMembers.length > 0) {
      const conflicting = finalizedItems.filter((i) => i.familyCompatibility?.status === 'CONFLICT');
      const clear = finalizedItems.filter((i) => i.familyCompatibility?.status === 'NO_KNOWN_CONFLICTS_FOUND');
      if (conflicting.length > 0) {
        keyDifferences.push(
          selectedMembers.length > 1
            ? `${conflicting.map((c) => c.product.name).join(', ')} flagged compatibility conflict(s) across ${selectedMembers.length} screened members.`
            : `${conflicting.map((c) => c.product.name).join(', ')} flagged compatibility conflict(s) for the selected member.`
        );
      }
      if (clear.length > 0 && conflicting.length > 0) {
        keyDifferences.push(
          `${clear.map((c) => c.product.name).join(', ')} showed no detected conflicts in available ingredients (verify packaging).`
        );
      }
    }

    state.keyDifferences = keyDifferences;

    // Privacy invariant: strip member names before returning differences to Gemini.
    const anonymizedDiffs = {
      itemCount: finalizedItems.length,
      winnerIndex,
      keyDifferencesCount: keyDifferences.length,
      itemsDigest: finalizedItems.map((it) => ({
        name: it.product.name,
        nutriScore: it.product.nutriScore,
        energyKcal: it.product.nutriments.energyKcal,
        sugars: it.product.nutriments.sugars,
        protein: it.product.nutriments.protein,
        fat: it.product.nutriments.fat,
        sodium: it.product.nutriments.sodium,
        userPrice: it.product.userPrice ?? null,
        compatibilityStatus: it.familyCompatibility?.status ?? 'not_checked',
        conflictMemberCount: it.groupSummary?.conflictCount ?? (it.familyCompatibility?.status === 'CONFLICT' ? 1 : 0),
      })),
    };
    recordLog('success', { itemCount: finalizedItems.length, winnerIndex }, anonymizedDiffs);
    return anonymizedDiffs;
  }

  if (toolName === 'recommend_alternatives') {
    if (!state.product) {
      const out = {
        skipped: true,
        message: 'Alternatives not searched: no base product loaded.',
      };
      recordLog('warning', {}, out);
      return out;
    }

    const customQuery = typeof args.searchQuery === 'string' ? args.searchQuery.trim() : '';
    const derivedQuery = customQuery.length >= 2 ? customQuery : deriveAlternativeSearchTerms(state.product);
    if (!derivedQuery || derivedQuery.trim().length < 2) {
      const out = {
        skipped: true,
        message: 'Alternatives not searched: no search keywords could be derived.',
      };
      recordLog('warning', {}, out);
      return out;
    }

    const selectedMembers = getSelectedMembers(input);
    const { alternatives: evaluated, error } = await findAndEvaluateAlternatives(
      state.product,
      selectedMembers,
      { customQuery: derivedQuery }
    );
    state.alternatives = evaluated;

    if (error && evaluated.candidatesEvaluated === 0) {
      const out = { queryUsed: evaluated.queryUsed, foundCount: 0, error };
      recordLog('warning', { queryUsed: evaluated.queryUsed }, out);
      return out;
    }

    const anonymizedSummary = {
      queryUsed: evaluated.queryUsed,
      candidatesEvaluated: evaluated.candidatesEvaluated,
      excludedDueToConflict: evaluated.excludedDueToConflict,
      excludedNotHealthier: evaluated.excludedNotHealthier,
      flaggedIncompleteIngredients: evaluated.flaggedIncompleteIngredients,
      hasFullGroupMatch: evaluated.hasFullGroupMatch ?? true,
      selectedMemberCount: evaluated.selectedMemberCount ?? selectedMembers.length,
      recommendedCount: evaluated.recommendations.length,
      topRecommendationNames: evaluated.recommendations.slice(0, 3).map((r) => r.name),
    };
    recordLog(
      evaluated.recommendations.length > 0 ? 'success' : 'warning',
      { queryUsed: evaluated.queryUsed },
      anonymizedSummary
    );
    return anonymizedSummary;
  }

  if (toolName === 'remember') {
    if (!input.userId || !input.familyId) {
      const out = { saved: false, error: 'No household context available to store memory.' };
      recordLog('warning', {}, out);
      return out;
    }
    const rawKind = typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : 'note';
    const kind: AgentMemoryKind =
      rawKind === 'preference' || rawKind === 'rejection' ? rawKind : 'note';
    const content = typeof args.content === 'string' ? args.content.trim().slice(0, 450) : '';
    if (!content) {
      const out = { saved: false, error: 'Memory content cannot be empty.' };
      recordLog('warning', {}, out);
      return out;
    }
    const productRef =
      typeof args.productRef === 'string' && args.productRef.trim()
        ? args.productRef.trim().slice(0, 160)
        : state.product?.barcode || state.product?.name || null;

    const record = await db.agentMemories.create({
      userId: input.userId,
      familyId: input.familyId,
      kind,
      content,
      productRef,
    });
    const out = {
      saved: true,
      memoryId: record.id,
      kind: record.kind,
      content: record.content,
      productRef: record.productRef,
    };
    recordLog('success', { kind, productRef }, out);
    return out;
  }

  if (toolName === 'recall') {
    if (!input.userId || !input.familyId) {
      const out = { available: false, memories: [], message: 'No household context available.' };
      recordLog('warning', {}, out);
      return out;
    }
    const query = typeof args.query === 'string' ? args.query.trim() : undefined;
    const rawKind = typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : '';
    const kind: AgentMemoryKind | undefined =
      rawKind === 'preference' || rawKind === 'rejection' || rawKind === 'note' ? rawKind : undefined;
    const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 10;
    const limit = Math.max(1, Math.min(20, Math.floor(rawLimit)));

    const records = await db.agentMemories.listByFamily(input.userId, input.familyId, {
      query,
      kind,
      limit,
    });

    const out = {
      available: true,
      count: records.length,
      memories: records.map((m) => ({
        kind: m.kind,
        content: m.content,
        productRef: m.productRef,
        createdAt: m.createdAt.slice(0, 10),
      })),
    };
    recordLog('success', { query: query || null, kind: kind || null, limit }, out);
    return out;
  }

  if (toolName === 'log_purchase') {
    const productName =
      typeof args.productName === 'string' && args.productName.trim()
        ? args.productName.trim().slice(0, 200)
        : state.product?.name || 'Food Item';
    const rawQty = typeof args.quantity === 'number' && Number.isFinite(args.quantity) ? args.quantity : 1;
    const quantity = Math.max(0.01, Math.min(10000, rawQty));
    const rawPrice = typeof args.unitPrice === 'number' && Number.isFinite(args.unitPrice) ? args.unitPrice : 0;
    const unitPrice = Math.max(0, Math.min(100000, Math.round(rawPrice * 100) / 100));
    const category =
      typeof args.category === 'string' && args.category.trim()
        ? args.category.trim().slice(0, 120)
        : state.product?.category || 'Uncategorized';

    const selectedMembers = getSelectedMembers(input);
    const payload: Record<string, unknown> = {
      productName,
      brand: state.product?.brand ?? null,
      barcode: state.product?.barcode ?? null,
      category,
      source: state.product?.source ?? 'manual_entry',
      quantity,
      unitPrice,
      nutriScore: state.product?.nutriScore ?? null,
      familyMemberId: selectedMembers.length === 1 ? selectedMembers[0].id : null,
      familyMemberName: selectedMembers.length > 1 ? 'Multiple members' : null,
    };

    // Constraint 3: NEVER write to db.purchases directly—create a confirmation-gated pending_action.
    const pendingAction: PendingActionRecord =
      input.userId && input.familyId
        ? await db.pendingActions.create({
            userId: input.userId,
            familyId: input.familyId,
            type: 'log_purchase',
            title: `Log purchase: ${quantity} × ${productName} (${Math.round(quantity * unitPrice * 100) / 100})`,
            description: reason,
            payload,
          })
        : {
            id: crypto.randomBytes(12).toString('hex'),
            userId: input.userId || '',
            familyId: input.familyId || '',
            type: 'log_purchase',
            status: 'pending',
            title: `Log purchase: ${quantity} × ${productName}`,
            description: reason,
            payload,
            createdAt: new Date().toISOString(),
            resolvedAt: null,
          };

    state.pendingActions.push(pendingAction);
    const out = {
      status: 'pending_confirmation',
      executed: false,
      pending_action: pendingAction,
    };
    recordLog('warning', { type: 'log_purchase', productName, quantity, unitPrice }, out);
    return out;
  }

  if (toolName === 'add_to_shopping_list') {
    const name =
      typeof args.name === 'string' && args.name.trim()
        ? args.name.trim().slice(0, 200)
        : state.product?.name || 'Grocery Item';
    const category =
      typeof args.category === 'string' && args.category.trim()
        ? args.category.trim().slice(0, 120)
        : state.product?.category || 'Uncategorized';
    const quantity =
      typeof args.quantity === 'string' && args.quantity.trim()
        ? args.quantity.trim().slice(0, 60)
        : '1';
    const estimatedPrice =
      typeof args.estimatedPrice === 'number' && Number.isFinite(args.estimatedPrice) && args.estimatedPrice >= 0
        ? Math.round(args.estimatedPrice * 100) / 100
        : null;
    const notes = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim().slice(0, 300) : null;

    const payload: Record<string, unknown> = {
      name,
      category,
      quantity,
      estimatedPrice,
      barcode: state.product?.barcode ?? null,
      notes,
    };

    // Constraint 3: NEVER write to db.shoppingList directly—create a confirmation-gated pending_action.
    const pendingAction: PendingActionRecord =
      input.userId && input.familyId
        ? await db.pendingActions.create({
            userId: input.userId,
            familyId: input.familyId,
            type: 'add_to_shopping_list',
            title: `Add to shopping list: ${name} (${quantity})`,
            description: reason,
            payload,
          })
        : {
            id: crypto.randomBytes(12).toString('hex'),
            userId: input.userId || '',
            familyId: input.familyId || '',
            type: 'add_to_shopping_list',
            status: 'pending',
            title: `Add to shopping list: ${name} (${quantity})`,
            description: reason,
            payload,
            createdAt: new Date().toISOString(),
            resolvedAt: null,
          };

    state.pendingActions.push(pendingAction);
    const out = {
      status: 'pending_confirmation',
      executed: false,
      pending_action: pendingAction,
    };
    recordLog('warning', { type: 'add_to_shopping_list', name, quantity }, out);
    return out;
  }

  if (toolName === 'ask_user') {
    const question =
      typeof args.question === 'string' && args.question.trim()
        ? args.question.trim()
        : 'Could you share the product name or upload a clear photo of the ingredients and nutrition panel?';
    const options = Array.isArray(args.options)
      ? args.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).slice(0, 4)
      : [];
    const missingInfo =
      typeof args.missingInfo === 'string' && args.missingInfo.trim() ? args.missingInfo.trim() : null;

    state.pausedForUser = true;
    state.clarificationRequest = { question, options, missingInfo, reason };

    const out = { pausedForUser: true, question, options, missingInfo };
    recordLog('warning', { missingInfo }, out);
    return out;
  }

  const unknownOut = { error: `Unknown tool requested: ${toolName}` };
  recordLog('error', { toolName }, unknownOut);
  return unknownOut;
}
