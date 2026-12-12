/**
 * Deterministic step-by-step analysis workflow and plain-English report summary builder used when
 * `GEMINI_API_KEY` is unconfigured or Gemini fails/times out within the 45s agent budget.
 * Called by `geminiRunner.ts`; depends on `deterministicRules.ts`, `toolExecutor.ts`, and `types.ts`.
 */
import { deriveAlternativeSearchTerms } from '../deterministicRules.ts';
import { executeAgentTool } from './toolExecutor.ts';
import { getSelectedMembers, type AgentExecutionState, type RunAgentAnalysisInput } from './types.ts';

/**
 * Builds a plain-English fallback summary paragraph from completed deterministic tool
 * results when Gemini is unavailable, timed out, or returned empty text.
 *
 * @param state - Completed agent execution state containing product and check outputs.
 * @param memberSelected - Whether a family member profile was selected for screening.
 * @returns Concise multi-sentence summary string.
 */
export function buildDeterministicSummary(state: AgentExecutionState, memberSelected: boolean): string {
  if (state.comparisonItems.length >= 2) {
    const parts: string[] = [];
    if (state.comparisonWinnerReason) {
      parts.push(state.comparisonWinnerReason);
    }
    if (state.keyDifferences.length > 0) {
      parts.push(state.keyDifferences.slice(0, 3).join(' '));
    }
    return parts.length > 0
      ? parts.join(' ')
      : 'Comparison completed across selected products using available nutrition and ingredient data.';
  }

  if (!state.productFound || !state.product) {
    if (state.recalledMemoriesCount && state.recalledMemoriesCount > 0) {
      return `Checked household memory (${state.recalledMemoriesCount} saved note(s)), and no conflicting product was loaded. Share a barcode, product name, or label photo to inspect a specific food.`;
    }
    return 'This barcode could not be located in Open Food Facts. Please capture the package label with the OCR Label Scanner or enter the item manually.';
  }
  const parts: string[] = [];
  parts.push(
    `Completed analysis for ${state.product.name}${state.product.brand ? ` (${state.product.brand})` : ''}.`
  );

  if (state.ingredientAnalysis && !state.ingredientAnalysis.ingredientsAvailable) {
    parts.push(
      'Ingredient information is currently unavailable, so allergen screening is incomplete—verify the physical package or submit an OCR label scan.'
    );
  } else if (state.ingredientAnalysis && state.ingredientAnalysis.detectedAllergens.length > 0) {
    parts.push(`Detected standard allergen groups: ${state.ingredientAnalysis.detectedAllergens.join(', ')}.`);
  }

  if (state.groupSummary && state.groupSummary.totalMembers > 1) {
    const gs = state.groupSummary;
    if (gs.conflictCount > 0) {
      parts.push(
        `Family screening flagged conflicts for ${gs.conflictCount} of ${gs.totalMembers} selected members (${gs.cautionCount} caution, ${gs.clearCount} clear).`
      );
    } else if (gs.cautionCount > 0) {
      parts.push(
        `No conflicts matched available metadata across ${gs.totalMembers} selected members, but missing ingredients require manual package verification.`
      );
    } else {
      parts.push(
        `No registered conflicts were found in available ingredient data across all ${gs.totalMembers} selected members.`
      );
    }
  } else if (state.familyCompatibility) {
    if (state.familyCompatibility.status === 'CONFLICT') {
      parts.push(
        `Deterministic family screening flagged ${state.familyCompatibility.conflicts.length} conflict(s) for ${state.familyCompatibility.memberName}.`
      );
    } else if (state.familyCompatibility.status === 'CAUTION_INCOMPLETE_DATA') {
      parts.push(
        `No conflicts matched available metadata for ${state.familyCompatibility.memberName}, but missing ingredients require manual package verification.`
      );
    } else {
      parts.push(
        `No registered conflicts were found in available ingredient data for ${state.familyCompatibility.memberName}.`
      );
    }
  } else if (!memberSelected) {
    parts.push('No family member profile was selected for compatibility screening.');
  }

  if (state.nutritionalAnalysis && state.nutritionalAnalysis.concerns.length > 0) {
    parts.push(`Nutritional concerns noted: ${state.nutritionalAnalysis.concerns.slice(0, 2).join(' ')}`);
  }

  if (state.alternatives) {
    parts.push(
      `Evaluated ${state.alternatives.candidatesEvaluated} candidates and ranked ${state.alternatives.recommendations.length} potential alternative(s) (verify physical label before consumption).`
    );
  }

  return parts.join(' ');
}

/**
 * Executes the standard food analysis pipeline sequentially on the backend without Gemini:
 * 1) barcode lookup (if needed), 2) ingredient analysis, 3) nutrition check (+ IFCT fallback),
 * 4) family compatibility check (if member selected), and 5) alternatives search on conflict or request.
 *
 * @param input - Analysis task parameters and selected family member.
 * @param state - Mutable execution state populated step by step.
 * @returns Promise that resolves once all applicable deterministic steps finish.
 */
export async function runDeterministicWorkflow(
  input: RunAgentAnalysisInput,
  state: AgentExecutionState
): Promise<void> {
  const selectedMembers = getSelectedMembers(input);
  if (input.taskType === 'compare_products' && input.comparisonProducts && input.comparisonProducts.length >= 2) {
    for (let i = 0; i < input.comparisonProducts.length; i++) {
      const p = input.comparisonProducts[i];
      await executeAgentTool(
        'analyze_ingredients_and_allergens',
        { productIndex: i, reason: `Inspect ingredients and allergens for comparison item ${i + 1}: ${p.name}` },
        input,
        state
      );
      await executeAgentTool(
        'analyze_nutrition',
        { productIndex: i, reason: `Evaluate per-100g nutrition for comparison item ${i + 1}: ${p.name}` },
        input,
        state
      );
      if (selectedMembers.length > 0) {
        await executeAgentTool(
          'check_family_compatibility',
          { productIndex: i, reason: `Compare item ${i + 1} (${p.name}) against selected family member profile(s)` },
          input,
          state
        );
      }
    }
    await executeAgentTool(
      'compute_comparison_differences',
      { reason: 'Compute side-by-side nutritional, price, and compatibility differences.' },
      input,
      state
    );
    return;
  }

  if (input.taskType === 'chat') {
    if (input.userId && input.familyId) {
      const recalled = await executeAgentTool(
        'recall',
        { query: input.chatMessage || state.product?.name || '', limit: 8, reason: 'Load relevant household memories for follow-up question.' },
        input,
        state
      );
      if (typeof recalled.count === 'number') {
        state.recalledMemoriesCount = recalled.count;
      }
    }

    const msg = (input.chatMessage || '').trim();
    // If the user asks about a different variant (e.g., "what about the sugar-free one?"), search Open Food Facts cleanly.
    const variantKeywords = msg
      .replace(/^(what about|how about|show me|try|check|compare|is there)\s+/i, '')
      .replace(/\b(the|a|an|one|version|brand|for|me|please)\b/gi, ' ')
      .replace(/[?!.]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (variantKeywords.length >= 3 && (!state.product || /\b(what about|how about|instead|sugar[- ]free|low[- ]|other|alternative)\b/i.test(msg))) {
      const baseContext = state.product?.category || state.product?.name?.split(' ').slice(0, 2).join(' ') || '';
      const searchQuery =
        state.product && variantKeywords.split(' ').length <= 3 && !variantKeywords.toLowerCase().includes(baseContext.toLowerCase())
          ? `${variantKeywords} ${baseContext}`.trim()
          : variantKeywords;
      await executeAgentTool(
        'search_products_by_keyword',
        {
          query: searchQuery,
          selectTopMatchAsProduct: true,
          limit: 5,
          reason: 'Search Open Food Facts for the product variant mentioned in follow-up chat.',
        },
        input,
        state
      );
    }

    if (!state.productFound || !state.product) {
      return;
    }
  }

  if (input.taskType === 'barcode_analysis' && !state.product) {
    await executeAgentTool(
      'retrieve_product_info',
      { barcode: input.barcode, reason: 'Retrieve product metadata from Open Food Facts by barcode.' },
      input,
      state
    );
  }

  if (!state.productFound || !state.product) {
    return;
  }

  await executeAgentTool(
    'analyze_ingredients_and_allergens',
    { reason: 'Inspect available ingredients, standard allergens, and missing-data flags.' },
    input,
    state
  );

  await executeAgentTool(
    'analyze_nutrition',
    { reason: 'Evaluate available per-100g nutrition values against transparent thresholds.' },
    input,
    state
  );

  if (selectedMembers.length > 0) {
    await executeAgentTool(
      'check_family_compatibility',
      { reason: 'Run deterministic compatibility check against selected family member profile(s).' },
      input,
      state
    );
  }

  const hasConflict = state.familyCompatibility?.status === 'CONFLICT';
  const hasHighNutritionConcern = (state.nutritionalAnalysis?.concerns.length ?? 0) >= 2;
  const shouldRecommend =
    Boolean(input.requestAlternatives) ||
    hasConflict ||
    hasHighNutritionConcern;

  if (shouldRecommend) {
    await executeAgentTool(
      'recommend_alternatives',
      {
        searchQuery: deriveAlternativeSearchTerms(state.product),
        reason: hasConflict
          ? 'Search Open Food Facts for alternatives after detecting a family compatibility conflict.'
          : 'Search Open Food Facts for nutritionally comparable alternatives.',
      },
      input,
      state
    );
  }

  // Record clear deterministic gap/conflict observations cleanly in state.reflections.
  if (!state.product.ingredientsText) {
    state.reflections.push(
      'Missing evidence: Ingredients list is unavailable; allergen safety requires verifying the physical package.'
    );
  }
  if (state.nutritionalAnalysis && state.nutritionalAnalysis.missingNutrients.length > 0) {
    state.reflections.push(
      `Missing nutrition values: ${state.nutritionalAnalysis.missingNutrients.join(', ')}.`
    );
  }
  if (hasConflict) {
    state.reflections.push(
      `Replan action: Compatibility conflict detected (${state.familyCompatibility?.conflicts.length ?? 0}); searched safer alternatives.`
    );
  }
  if (state.reflections.length === 0) {
    state.reflections.push(
      'Observation: Deterministic safety, nutrition, and compatibility checks completed with no missing-data contradictions.'
    );
  }
}
