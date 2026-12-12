/**
 * Reasoning, planning, reflection, and verification helpers for the Food Intelligence Agent.
 * Generates an initial execution plan, extracts `[REFLECTION]` notes or deterministic gap checks,
 * and runs a final verifier pass (Gemini + rule-based) so unsupported claims are flagged/removed.
 * Called by `geminiRunner.ts` and `deterministicFallback.ts`; depends on `client.ts` and `types.ts`.
 */
import type { AgentVerificationResult } from '../../types.ts';
import { AGENT_MODEL, getGeminiClient, withTimeout } from './client.ts';
import { buildDeterministicSummary } from './deterministicFallback.ts';
import type { AgentExecutionState, RunAgentAnalysisInput } from './types.ts';

/**
 * Builds a clear deterministic baseline plan when Gemini planning is unavailable or skipped.
 *
 * @param input - Task parameters (`taskType`, member flag, alternatives flag, label image flag).
 * @returns Ordered list of 3–6 short plan steps.
 */
export function buildDefaultPlan(input: RunAgentAnalysisInput): string[] {
  if (input.taskType === 'chat') {
    const steps: string[] = [];
    if (input.userId && input.familyId) {
      steps.push('Recall relevant household preferences, rejections, or notes from memory.');
    }
    steps.push('Search or inspect the requested food item or variant using prior conversation context.');
    steps.push('Run deterministic ingredient, nutrition, and family compatibility checks on any selected item.');
    return steps;
  }

  if (input.taskType === 'compare_products') {
    const count = input.comparisonProducts?.length ?? 0;
    const steps = [
      `Inspect ingredients, allergens, and per-100g nutrition across all ${count} comparison products.`,
    ];
    if (input.familyMember) {
      steps.push('Screen every compared product deterministically against the family profile on the backend.');
    }
    if (input.userId && input.familyId) {
      steps.push('Check household budget or purchase history if prices affect family value.');
    }
    steps.push('Compute deterministic nutritional and compatibility differences across all compared items.');
    return steps;
  }

  const steps: string[] = [];
  if (input.taskType === 'barcode_analysis') {
    steps.push('Look up product metadata in Open Food Facts by barcode (and retry by keyword/IFCT if missing).');
  } else if (input.rawEntryText) {
    steps.push('Interpret raw natural-language entry into structured product name, category, and quantity.');
  } else {
    steps.push('Inspect supplied product payload and verify available ingredients and nutrition fields.');
  }

  steps.push('Run deterministic ingredient, allergen, and E-number additive analysis.');
  steps.push('Evaluate per-100g nutrition thresholds (and apply IFCT fallback if manual nutrition is blank).');

  if (input.familyMember) {
    steps.push('Check family compatibility deterministically on the backend without exposing profile details.');
  }
  if (input.userId && input.familyId) {
    steps.push('Check household budget or purchase history if useful for value assessment.');
  }
  if (input.requestAlternatives) {
    steps.push('Search and rank safer, healthier alternatives in a matching category.');
  }
  return steps;
}

/**
 * Asks Gemini to emit a concise 3–5 step execution plan before entering the tool loop
 * (strictly anonymized context only), falling back to `buildDefaultPlan` on timeout/failure.
 *
 * @param sanitizedTaskContext - Anonymized task payload with zero family health data.
 * @param input - Original task parameters for fallback planning.
 * @param timeoutMs - Maximum wait time for the planning call.
 * @returns Array of plan step strings.
 */
export function accumulateUsage(
  stats: AgentExecutionState['stats'] | undefined,
  usageMetadata:
    | {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      }
    | undefined
): void {
  if (!stats) return;
  stats.geminiCallsCount += 1;
  if (!usageMetadata) return;
  if (typeof usageMetadata.promptTokenCount === 'number' && Number.isFinite(usageMetadata.promptTokenCount)) {
    stats.promptTokens += usageMetadata.promptTokenCount;
  }
  if (typeof usageMetadata.candidatesTokenCount === 'number' && Number.isFinite(usageMetadata.candidatesTokenCount)) {
    stats.completionTokens += usageMetadata.candidatesTokenCount;
  }
  if (typeof usageMetadata.totalTokenCount === 'number' && Number.isFinite(usageMetadata.totalTokenCount)) {
    stats.totalTokens += usageMetadata.totalTokenCount;
  }
}

export async function generateInitialPlan(
  sanitizedTaskContext: Record<string, unknown>,
  input: RunAgentAnalysisInput,
  timeoutMs: number,
  stats?: AgentExecutionState['stats']
): Promise<string[]> {
  const ai = input.aiClient !== undefined ? input.aiClient : getGeminiClient();
  if (!ai || timeoutMs < 1500) {
    return buildDefaultPlan(input);
  }

  try {
    const resp = await withTimeout(
      ai.models.generateContent({
        model: AGENT_MODEL,
        contents: `Create a concise 3 to 5 step action plan to evaluate safety, nutrition, family compatibility, and household value for this food analysis task. Return JSON only: {"plan": ["step 1", "step 2", ...]}.\nTask context:\n${JSON.stringify(
          sanitizedTaskContext,
          null,
          2
        )}`,
        config: {
          responseMimeType: 'application/json',
        },
      }),
      Math.min(6000, timeoutMs),
      'Gemini planning step'
    );
    accumulateUsage(stats, resp.usageMetadata);

    const raw = (resp.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    if (!raw) return buildDefaultPlan(input);
    const parsed = JSON.parse(raw) as { plan?: unknown };
    if (Array.isArray(parsed.plan)) {
      const cleaned = parsed.plan
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 6);
      if (cleaned.length > 0) return cleaned;
    }
  } catch {
    // Fall back silently to deterministic baseline plan so the agent run continues smoothly.
  }
  return buildDefaultPlan(input);
}

/**
 * Extracts `[REFLECTION]: ...` lines from a Gemini response message and returns both the
 * extracted reflection notes and the remaining user-facing summary text.
 *
 * @param rawText - Raw `.text` output from a Gemini turn.
 * @returns Cleaned `cleanText` and array of extracted `extractedReflections`.
 */
export function extractReflectionsFromText(rawText: string): {
  cleanText: string;
  extractedReflections: string[];
} {
  const lines = rawText.split(/\r?\n/);
  const keptLines: string[] = [];
  const extractedReflections: string[] = [];

  for (const line of lines) {
    const match = line.match(/^\s*\[?REFLECTION\]?\s*:\s*(.+)$/i);
    if (match && match[1].trim()) {
      extractedReflections.push(match[1].trim());
    } else {
      keptLines.push(line);
    }
  }

  return {
    cleanText: keptLines.join('\n').trim(),
    extractedReflections,
  };
}

/**
 * Builds deterministic gap/contradiction reflections from executed tool outputs when the agent
 * didn't emit explicit reflection notes (for example in fallback mode or silent tool turns).
 *
 * @param state - Current agent execution state after tool calls.
 * @returns Array of concise observation/reflection notes.
 */
export function buildDeterministicReflections(state: AgentExecutionState): string[] {
  const notes: string[] = [];
  if (state.comparisonItems.length >= 2) {
    const missingIngItems = state.comparisonItems.filter((i) => !i.ingredientAnalysis.ingredientsAvailable);
    const conflictItems = state.comparisonItems.filter(
      (i) => i.familyCompatibility?.status === 'CONFLICT'
    );
    if (missingIngItems.length > 0) {
      notes.push(
        `Missing evidence: ${missingIngItems.map((i) => i.product.name).join(', ')} lack full ingredient lists.`
      );
    }
    if (conflictItems.length > 0) {
      notes.push(
        `Conflict detected across comparison items: ${conflictItems.map((i) => i.product.name).join(', ')} flagged compatibility conflicts.`
      );
    }
    if (notes.length === 0) {
      notes.push('Observation: All compared items were evaluated deterministically with consistent tool metrics.');
    }
    return notes;
  }

  if (!state.productFound || !state.product) {
    notes.push('Observation: Product lookup did not find a match; alternative identification (OCR or manual entry) is needed.');
    return notes;
  }

  if (!state.product.ingredientsText) {
    notes.push('Missing evidence: Ingredient list is unavailable, so hidden allergens cannot be ruled out without checking the physical label.');
  }
  if (state.nutritionalAnalysis && state.nutritionalAnalysis.missingNutrients.length > 0) {
    notes.push(
      `Missing evidence: ${state.nutritionalAnalysis.missingNutrients.length} nutrition field(s) are unavailable (${state.nutritionalAnalysis.missingNutrients.slice(0, 4).join(', ')}).`
    );
  }
  if (state.familyCompatibility?.status === 'CONFLICT') {
    notes.push(
      `Conflict detected: Compatibility check triggered ${state.familyCompatibility.conflicts.length} conflict(s); searching safer alternatives is warranted.`
    );
  }
  if (notes.length === 0) {
    notes.push('Observation: Tool results are consistent with no missing ingredients or nutrition contradictions.');
  }
  return notes;
}

/**
 * Deterministic rule-based verifier checking a candidate final summary against verified
 * tool outputs inside `AgentExecutionState`. Flags false allergen-free promises,
 * compatibility contradictions, unavailable nutrient claims, and phantom alternatives.
 *
 * @param summary - Final summary prose to check.
 * @param state - Ground-truth tool execution state produced during the run.
 * @returns `AgentVerificationResult` with `passed` flag and list of detected `issues`.
 */
export function verifySummaryRuleBased(
  summary: string,
  state: AgentExecutionState
): AgentVerificationResult {
  const issues: string[] = [];
  const text = summary.trim();

  if (!text) {
    issues.push('Agent summary is empty.');
    return { passed: false, issues };
  }

  if (state.comparisonItems.length >= 2) {
    if (
      /\b(guaranteed allergen[- ]free|100% safe|completely allergen[- ]free|completely safe)\b/i.test(text)
    ) {
      issues.push('Comparison summary makes an absolute safety/allergen-free guarantee not permitted by safety rules.');
    }
    const hasAllConflicts = state.comparisonItems.every(
      (i) => i.familyCompatibility?.status === 'CONFLICT'
    );
    if (
      hasAllConflicts &&
      /\b(no conflicts?|all products are safe|compatible)\b/i.test(text) &&
      !/\bnot safe\b|\bunsafe\b/i.test(text)
    ) {
      issues.push('Summary claims products are safe/conflict-free even though all compared products flagged conflicts.');
    }
    return { passed: issues.length === 0, issues };
  }

  if (!state.productFound || !state.product) {
    if (/\b(no known conflicts|safe to eat|allergen[- ]free|per 100g contains)\b/i.test(text)) {
      issues.push('Summary makes safety or nutrition claims even though no product was found.');
    }
    return { passed: issues.length === 0, issues };
  }

  const compat = state.familyCompatibility;
  const ing = state.ingredientAnalysis;
  const nut = state.product.nutriments;

  // 1. Check for contradiction with CONFLICT compatibility result.
  if (compat?.status === 'CONFLICT') {
    if (
      /\b(no conflicts?|no known conflicts?|safe for|is compatible|fully compatible)\b/i.test(text) &&
      !/\bnot safe\b|\bunsafe\b/i.test(text)
    ) {
      issues.push('Summary claims no conflicts or safe compatibility despite deterministic CONFLICT status.');
    }
  }

  // 2. Flag absolute allergen-free guarantees or false allergen claims when ingredients are missing or allergens exist.
  const ingredientsUnavailable = !state.product.ingredientsText || ing?.ingredientsAvailable === false;
  if (
    /\b(guaranteed allergen[- ]free|100% safe|completely allergen[- ]free|completely safe)\b/i.test(text)
  ) {
    issues.push('Summary makes an absolute safety/allergen-free guarantee not permitted by safety rules.');
  }
  if (ingredientsUnavailable && /\b(no allergens|allergen[- ]free|free of allergens)\b/i.test(text)) {
    issues.push('Summary claims no allergens even though ingredients text is unavailable.');
  }
  if ((ing?.detectedAllergens.length ?? 0) > 0 && /\b(no allergens|allergen[- ]free|free of allergens)\b/i.test(text)) {
    issues.push('Summary claims no allergens despite allergens detected by ingredient rules.');
  }

  // 3. Flag claims about specific nutrients that are actually null/unavailable.
  if (
    nut.sugars === null &&
    /\b(sugar[- ]free|zero sugar|0\s*g\s*(?:of\s*)?sugars?|low sugar|\d+(?:\.\d+)?\s*g\s*(?:of\s*)?sugars?)\b/i.test(text)
  ) {
    issues.push('Summary makes a sugar content claim, but sugars per 100g is unavailable.');
  }
  if (
    nut.sodium === null &&
    /\b(sodium[- ]free|zero sodium|low sodium|\d+(?:\.\d+)?\s*(?:m?g)\s*(?:of\s*)?sodium)\b/i.test(text)
  ) {
    issues.push('Summary makes a sodium content claim, but sodium per 100g is unavailable.');
  }
  if (
    nut.protein === null &&
    /\b(high protein|\d+(?:\.\d+)?\s*g\s*(?:of\s*)?protein)\b/i.test(text)
  ) {
    issues.push('Summary makes a protein content claim, but protein per 100g is unavailable.');
  }
  if (nut.energyKcal === null && /\b\d+(?:\.\d+)?\s*kcal\b/i.test(text)) {
    issues.push('Summary quotes an energy (kcal) figure, but energyKcal is unavailable.');
  }

  // 4. Flag claimed alternatives when none were retrieved or ranked.
  const recCount = state.alternatives?.recommendations.length ?? 0;
  if (
    recCount === 0 &&
    /\b(found [1-9]\d*\s+(?:healthier |safer |potential )?alternatives|recommended alternatives include|retrieved alternatives include)\b/i.test(
      text
    )
  ) {
    issues.push('Summary claims alternative recommendations were found when none exist in tool outputs.');
  }

  return { passed: issues.length === 0, issues };
}

/**
 * Verifies the final `agentSummary` using both deterministic factual checks and (when Gemini is active
 * and time budget allows) a second anonymized Gemini verifier call. If unsupported claims are found,
 * flags them in `verification.issues` and falls back to or adopts the grounded summary.
 *
 * @param draftSummary - Proposed final prose summary from the main agent turn or fallback.
 * @param state - Ground-truth tool execution state.
 * @param memberSelected - Whether a family member was selected for screening.
 * @param remainingMs - Remaining wall-clock budget before global deadline.
 * @returns Verified/sanitized summary string plus `{ passed, issues }` verification object.
 */
export async function verifyAgentSummary(
  draftSummary: string,
  state: AgentExecutionState,
  memberSelected: boolean,
  remainingMs: number,
  aiClientOverride?: RunAgentAnalysisInput['aiClient']
): Promise<{ finalSummary: string; verification: AgentVerificationResult }> {
  const ruleCheck = verifySummaryRuleBased(draftSummary, state);
  const allIssues = [...ruleCheck.issues];
  let finalSummary = draftSummary;

  const ai = aiClientOverride !== undefined ? aiClientOverride : getGeminiClient();
  if (ai && remainingMs > 3000 && !state.pausedForUser) {
    try {
      // Strictly anonymized ground-truth digest for the verifier model (zero private health profile data).
      const verifiedToolFacts =
        state.comparisonItems.length >= 2
          ? {
              mode: 'compare_products',
              keyDifferences: state.keyDifferences,
              items: state.comparisonItems.map((it) => ({
                name: it.product.name,
                brand: it.product.brand,
                nutriScore: it.product.nutriScore,
                ingredientsAvailable: it.ingredientAnalysis.ingredientsAvailable,
                detectedAllergens: it.ingredientAnalysis.detectedAllergens,
                nutrimentsPer100g: it.product.nutriments,
                userPrice: it.product.userPrice ?? null,
                compatibilityStatus: it.familyCompatibility?.status ?? 'not_checked',
                conflictCount: it.familyCompatibility?.conflicts.length ?? 0,
              })),
            }
          : {
              productFound: state.productFound,
              productName: state.product?.name ?? null,
              brand: state.product?.brand ?? null,
              source: state.product?.source ?? null,
              ingredientsAvailable: state.ingredientAnalysis?.ingredientsAvailable ?? false,
              detectedAllergens: state.ingredientAnalysis?.detectedAllergens ?? [],
              detectedAdditivesCount: state.ingredientAnalysis?.detectedAdditives.length ?? 0,
              nutrimentsPer100g: state.product?.nutriments ?? null,
              nutritionConcerns: state.nutritionalAnalysis?.concerns ?? [],
              missingNutrients: state.nutritionalAnalysis?.missingNutrients ?? [],
              compatibilityChecked: Boolean(state.familyCompatibility),
              compatibilityStatus: state.familyCompatibility?.status ?? 'not_checked',
              conflictCount: state.familyCompatibility?.conflicts.length ?? 0,
              alternativesSearched: Boolean(state.alternatives),
              recommendedAlternativesCount: state.alternatives?.recommendations.length ?? 0,
            };

      const resp = await withTimeout(
        ai.models.generateContent({
          model: AGENT_MODEL,
          contents: `Verify whether this draft summary is 100% supported by the verified tool facts below. Flag any invented ingredient, nutrition number, conflict claim, or allergen-free guarantee. If issues exist, write a correctedSummary containing ONLY verified facts.\nReturn JSON only: {"passed": boolean, "issues": string[], "correctedSummary": string}.\n\nDraft summary:\n${draftSummary}\n\nVerified tool facts:\n${JSON.stringify(
            verifiedToolFacts,
            null,
            2
          )}`,
          config: {
            responseMimeType: 'application/json',
          },
        }),
        Math.min(7000, remainingMs),
        'Gemini verifier step'
      );
      accumulateUsage(state.stats, resp.usageMetadata);

      const raw = (resp.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      if (raw) {
        const parsed = JSON.parse(raw) as {
          passed?: unknown;
          issues?: unknown;
          correctedSummary?: unknown;
        };
        if (Array.isArray(parsed.issues)) {
          for (const iss of parsed.issues) {
            if (typeof iss === 'string' && iss.trim() && !allIssues.includes(iss.trim())) {
              allIssues.push(iss.trim());
            }
          }
        }
        if (
          (parsed.passed === false || allIssues.length > 0) &&
          typeof parsed.correctedSummary === 'string' &&
          parsed.correctedSummary.trim()
        ) {
          const candidate = parsed.correctedSummary.trim();
          const candidateRuleCheck = verifySummaryRuleBased(candidate, state);
          if (candidateRuleCheck.passed) {
            finalSummary = candidate;
          } else {
            finalSummary = buildDeterministicSummary(state, memberSelected);
          }
        }
      }
    } catch {
      // Keep deterministic verification result if verifier call fails/times out.
    }
  }

  // If deterministic verifier flagged an issue and Gemini didn't replace it with a verified text,
  // replace with the strictly grounded deterministic summary so unsupported claims are removed.
  if (!ruleCheck.passed && finalSummary === draftSummary) {
    finalSummary = buildDeterministicSummary(state, memberSelected);
  }

  return {
    finalSummary,
    verification: {
      passed: allIssues.length === 0,
      issues: allIssues,
    },
  };
}
