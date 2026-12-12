/**
 * Main Food Intelligence Agent orchestration loops (`runFoodIntelligenceAgent`, `runFoodComparisonAgent`)
 * plus shared Gemini client creation and `withTimeout` helpers.
 * Called by `agent.routes.ts` and `ocr.routes.ts`; depends on `@google/genai`, `toolExecutor.ts`, and `deterministicFallback.ts`.
 */
import type { Content } from '@google/genai';
import type {
  AgentAnalysisReport,
  AgentComparisonReport,
  AgentToolLog,
  FamilyMemberRecord,
  ProductData,
} from '../../types.ts';
import { deriveAlternativeSearchTerms } from '../deterministicRules.ts';
import type { OcrExtractionResult } from '../ocrVision.ts';
import {
  AGENT_GLOBAL_DEADLINE_MS,
  AGENT_MODEL,
  GEMINI_TURN_TIMEOUT_MS,
  MAX_GEMINI_TURNS,
  getGeminiClient,
  withTimeout,
} from './client.ts';
import { buildDeterministicSummary, runDeterministicWorkflow } from './deterministicFallback.ts';
import { AGENT_SYSTEM_INSTRUCTION } from './systemPrompt.ts';
import { AGENT_TOOL_DECLARATIONS } from './toolDeclarations.ts';
import { executeAgentTool } from './toolExecutor.ts';
import { evaluateBudgetWatch } from './proactivity.ts';
import { getSelectedMembers, type AgentExecutionState, type RunAgentAnalysisInput } from './types.ts';
import {
  accumulateUsage,
  buildDefaultPlan,
  buildDeterministicReflections,
  extractReflectionsFromText,
  generateInitialPlan,
  verifyAgentSummary,
  verifySummaryRuleBased,
} from './verifier.ts';

export { getGeminiClient, withTimeout, MAX_GEMINI_TURNS, AGENT_GLOBAL_DEADLINE_MS, verifySummaryRuleBased };

/**
 * Deterministic safety policy guard (Constraint 2): ALWAYS runs after the agent loop and guarantees
 * that whenever products exist, ingredient/allergen analysis, nutrition threshold checks,
 * and family compatibility screening (when a member is selected) were computed and preserved.
 */
async function enforceSafetyPolicyGuard(
  input: RunAgentAnalysisInput,
  state: AgentExecutionState,
  reasons: { ingredients: string; nutrition: string; family: string }
): Promise<void> {
  const selectedMembers = getSelectedMembers(input);

  if (input.taskType === 'compare_products' && state.comparisonDrafts.length >= 2) {
    for (let i = 0; i < state.comparisonDrafts.length; i++) {
      const draft = state.comparisonDrafts[i];
      if (!draft.ingredientAnalysis) {
        await executeAgentTool(
          'analyze_ingredients_and_allergens',
          { productIndex: i, reason: `${reasons.ingredients} (item ${i + 1})` },
          input,
          state
        );
      }
      if (!draft.nutritionalAnalysis) {
        await executeAgentTool(
          'analyze_nutrition',
          { productIndex: i, reason: `${reasons.nutrition} (item ${i + 1})` },
          input,
          state
        );
      }
      if (
        selectedMembers.length > 0 &&
        (!draft.familyCompatibility || (draft.memberCompatibility?.length ?? 0) !== selectedMembers.length)
      ) {
        await executeAgentTool(
          'check_family_compatibility',
          { productIndex: i, reason: `${reasons.family} (item ${i + 1})` },
          input,
          state
        );
      }
    }
    if (state.comparisonItems.length !== state.comparisonDrafts.length) {
      await executeAgentTool(
        'compute_comparison_differences',
        { reason: 'Finalize deterministic comparison differences and item matrix.' },
        input,
        state
      );
    }
    return;
  }

  if (!state.productFound || !state.product) return;

  if (!state.ingredientAnalysis) {
    await executeAgentTool(
      'analyze_ingredients_and_allergens',
      { reason: reasons.ingredients },
      input,
      state
    );
  }
  if (!state.nutritionalAnalysis) {
    await executeAgentTool(
      'analyze_nutrition',
      { reason: reasons.nutrition },
      input,
      state
    );
  }
  if (
    selectedMembers.length > 0 &&
    (!state.familyCompatibility || (state.memberCompatibility?.length ?? 0) !== selectedMembers.length)
  ) {
    await executeAgentTool(
      'check_family_compatibility',
      { reason: reasons.family },
      input,
      state
    );
  }
}

/**
 * Entry point for single-product analysis (`barcode_analysis`, `ocr_analysis`, or `manual_analysis`).
 * Runs a Gemini function-calling loop (up to `MAX_GEMINI_TURNS`, 10s per turn, 45s global deadline)
 * with an anonymized task context (privacy barrier), enforces mandatory deterministic safety checks
 * afterward, and automatically falls back to `runDeterministicWorkflow` if Gemini fails or times out.
 *
 * @param input - Task type, barcode or client product payload, optional family member, and flags.
 * @returns Complete `AgentAnalysisReport` including safety findings, warnings, and tool trace.
 */
export async function runFoodIntelligenceAgent(input: RunAgentAnalysisInput): Promise<AgentAnalysisReport> {
  const selectedMembers = getSelectedMembers(input);
  const comparisonDrafts =
    input.taskType === 'compare_products' && Array.isArray(input.comparisonProducts)
      ? input.comparisonProducts.map((p) => ({
          product: p,
          ingredientAnalysis: null,
          nutritionalAnalysis: null,
          familyCompatibility: null,
          memberCompatibility: [],
          groupSummary: null,
        }))
      : [];

  const state: AgentExecutionState = {
    product: input.providedProduct ?? null,
    productFound: Boolean(input.providedProduct),
    ingredientAnalysis: null,
    nutritionalAnalysis: null,
    familyCompatibility: null,
    memberCompatibility: [],
    groupSummary: null,
    alternatives: null,
    comparisonDrafts,
    comparisonItems: [],
    keyDifferences: [],
    comparisonWinnerIndex: null,
    comparisonWinnerReason: null,
    pendingActions: [],
    stats: {
      turnsUsed: 0,
      geminiCallsCount: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
    executionLogs: [],
    ifctMatchNote: null,
    plan: [],
    reflections: [],
  };

  let orchestrationMode: 'gemini_agent' | 'deterministic_fallback' = 'deterministic_fallback';
  let modelUsed: string | null = null;
  let geminiUnavailableReason: string | null = null;
  let agentSummary = '';

  const runStartedAt = Date.now();
  const ai = input.aiClient !== undefined ? input.aiClient : getGeminiClient();

  if (ai) {
    try {
      const sanitizedTaskContext = {
        taskType: input.taskType,
        barcode: input.barcode || null,
        productPreloaded: Boolean(input.providedProduct),
        preloadedSummary: input.providedProduct
          ? {
              name: input.providedProduct.name,
              brand: input.providedProduct.brand,
              category: input.providedProduct.category,
              source: input.providedProduct.source,
              hasIngredients: Boolean(input.providedProduct.ingredientsText),
              hasAnyNutriments: Object.values(input.providedProduct.nutriments).some((v) => v !== null),
              missingFields: input.providedProduct.missingFields,
            }
          : null,
        hasSelectedFamilyMember: selectedMembers.length > 0,
        selectedMemberCount: selectedMembers.length,
        memberRef:
          selectedMembers.length > 1
            ? 'authorized_selected_members'
            : selectedMembers.length === 1
              ? 'authorized_selected_member'
              : null,
        hasHouseholdContext: Boolean(input.userId && input.familyId),
        hasLabelImage: Boolean(input.labelImage && input.labelImage.imageBase64),
        comparisonProductCount: comparisonDrafts.length,
        comparisonProductSummaries:
          comparisonDrafts.length > 0
            ? comparisonDrafts.map((d, index) => ({
                index,
                name: d.product.name,
                brand: d.product.brand,
                category: d.product.category,
                hasIngredients: Boolean(d.product.ingredientsText),
                userPrice: d.product.userPrice ?? null,
              }))
            : null,
        requestAlternatives: Boolean(input.requestAlternatives),
        rawEntryText: input.rawEntryText || null,
        chatMessage: input.chatMessage || null,
      };

      // Phase 2 Plan step: ask Gemini to emit a short plan before entering the tool loop.
      const planTimeout = Math.max(0, AGENT_GLOBAL_DEADLINE_MS - (Date.now() - runStartedAt));
      state.plan = await generateInitialPlan(sanitizedTaskContext, input, planTimeout, state.stats);

      const historyContents: Content[] = Array.isArray(input.history)
        ? input.history
            .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
            .slice(-10)
            .map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: m.content.trim().slice(0, 1500) }],
            }))
        : [];

      const contents: Content[] = [
        ...historyContents,
        {
          role: 'user',
          parts: [
            {
              text: `${
                input.taskType === 'chat' && input.chatMessage
                  ? `Follow-up question from user: "${input.chatMessage}"\n\n`
                  : ''
              }Execute your food analysis plan using the available tools.\nPlan:\n${state.plan
                .map((step, idx) => `${idx + 1}. ${step}`)
                .join('\n')}\n\nTask payload:\n${JSON.stringify(sanitizedTaskContext, null, 2)}`,
            },
          ],
        },
      ];

      let turnsUsed = 0;

      while (turnsUsed < MAX_GEMINI_TURNS) {
        const remainingMs = AGENT_GLOBAL_DEADLINE_MS - (Date.now() - runStartedAt);
        if (remainingMs <= 500) {
          throw new Error('Food Intelligence Agent reached its 45-second global deadline; using deterministic fallback.');
        }

        turnsUsed++;
        state.stats.turnsUsed = turnsUsed;
        const response = await withTimeout(
          ai.models.generateContent({
            model: AGENT_MODEL,
            contents,
            config: {
              systemInstruction: AGENT_SYSTEM_INSTRUCTION,
              tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
            },
          }),
          Math.min(GEMINI_TURN_TIMEOUT_MS, remainingMs),
          'Gemini agent turn'
        );
        accumulateUsage(state.stats, response.usageMetadata);

        const modelContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;
        const { cleanText, extractedReflections } = extractReflectionsFromText(response.text || '');
        if (extractedReflections.length > 0) {
          state.reflections.push(...extractedReflections);
        }

        if (!calls || calls.length === 0) {
          agentSummary = cleanText;
          orchestrationMode = 'gemini_agent';
          modelUsed = AGENT_MODEL;
          break;
        }

        if (modelContent) {
          contents.push(modelContent as Content);
        }

        const remainingForToolsMs = AGENT_GLOBAL_DEADLINE_MS - (Date.now() - runStartedAt);
        if (remainingForToolsMs <= 500) {
          throw new Error('Food Intelligence Agent reached its 45-second global deadline; using deterministic fallback.');
        }

        const executedResults = await withTimeout(
          Promise.all(
            calls.map(async (call) => {
              const toolResult = await executeAgentTool(
                call.name || '',
                (call.args as Record<string, unknown>) || {},
                input,
                state
              );
              return { call, toolResult };
            })
          ),
          remainingForToolsMs,
          'Agent global deadline (45s)'
        );

        // Phase 2 Observe & Reflect prompt attached inside the last tool response so Gemini reflects on missing/contradictory evidence before acting next.
        const responseParts = executedResults.map(({ call, toolResult }, idx) => {
          const isLast = idx === executedResults.length - 1;
          return {
            functionResponse: {
              id: call.id,
              name: call.name || 'unknown_tool',
              response: isLast
                ? {
                    result: toolResult,
                    reflectionPrompt:
                      'Observe tool results above: Is any key info missing or contradictory? Should you replan or run another tool? Include a brief "REFLECTION: ..." line in your next response.',
                  }
                : { result: toolResult },
            },
          };
        });

        contents.push({
          role: 'user',
          parts: responseParts,
        });

        // Pause the loop immediately when `ask_user` requests clarification from the user.
        if (state.pausedForUser) {
          orchestrationMode = 'gemini_agent';
          modelUsed = AGENT_MODEL;
          break;
        }
      }

      if (Date.now() - runStartedAt >= AGENT_GLOBAL_DEADLINE_MS) {
        throw new Error('Food Intelligence Agent reached its 45-second global deadline; using deterministic fallback.');
      }

      // Final deterministic Safety Policy Guard (Constraint 2): model can add checks, never skip them.
      if ((state.productFound && state.product) || state.comparisonDrafts.length >= 2) {
        await enforceSafetyPolicyGuard(input, state, {
          ingredients: 'Mandatory deterministic safety policy check for ingredients and allergens.',
          nutrition: 'Mandatory deterministic nutritional threshold evaluation.',
          family: 'Mandatory deterministic family compatibility safety check.',
        });
        if (
          input.taskType !== 'compare_products' &&
          state.product &&
          !state.pausedForUser &&
          (state.familyCompatibility?.status === 'CONFLICT' || input.requestAlternatives) &&
          !state.alternatives
        ) {
          const remainingAltMs = AGENT_GLOBAL_DEADLINE_MS - (Date.now() - runStartedAt);
          if (remainingAltMs <= 1000) {
            throw new Error('Food Intelligence Agent reached its 45-second global deadline; using deterministic fallback.');
          }
          await withTimeout(
            executeAgentTool(
              'recommend_alternatives',
              {
                searchQuery: deriveAlternativeSearchTerms(state.product),
                reason: 'Retrieve Open Food Facts alternatives due to family conflict or explicit request.',
              },
              input,
              state
            ),
            remainingAltMs,
            'Agent global deadline (45s)'
          );
        }
      }

      if (state.reflections.length === 0) {
        state.reflections = buildDeterministicReflections(state);
      }

      if (!agentSummary) {
        agentSummary = state.pausedForUser && state.clarificationRequest
          ? `Clarification needed: ${state.clarificationRequest.question}`
          : buildDeterministicSummary(state, Boolean(input.familyMember));
      }
      orchestrationMode = 'gemini_agent';
      modelUsed = AGENT_MODEL;
    } catch (err) {
      geminiUnavailableReason =
        err instanceof Error ? err.message : 'Gemini API call failed; executed deterministic backend workflow.';
      orchestrationMode = 'deterministic_fallback';
      modelUsed = null;
      if (state.plan.length === 0) {
        state.plan = buildDefaultPlan(input);
      }
      const withinDeadline = Date.now() - runStartedAt < AGENT_GLOBAL_DEADLINE_MS;
      if (state.executionLogs.length === 0 && withinDeadline) {
        await runDeterministicWorkflow(input, state);
      } else {
        // Complete any fast local deterministic checks (skipping slow remote calls if deadline elapsed).
        if (!state.productFound && input.taskType === 'barcode_analysis' && !state.product) {
          await executeAgentTool(
            'retrieve_product_info',
            { barcode: input.barcode, reason: 'Fallback barcode lookup' },
            input,
            state
          );
        }
        if ((state.productFound && state.product) || state.comparisonDrafts.length >= 2) {
          await enforceSafetyPolicyGuard(input, state, {
            ingredients: 'Fallback ingredient safety policy check',
            nutrition: 'Fallback nutrition safety policy check',
            family: 'Fallback family compatibility safety policy check',
          });
          if (
            input.taskType !== 'compare_products' &&
            state.product &&
            withinDeadline &&
            (state.familyCompatibility?.status === 'CONFLICT' || input.requestAlternatives) &&
            !state.alternatives
          ) {
            await executeAgentTool('recommend_alternatives', { reason: 'Fallback alternatives search' }, input, state);
          }
        }
      }
      if (state.reflections.length === 0) {
        state.reflections = buildDeterministicReflections(state);
      }
      agentSummary = buildDeterministicSummary(state, selectedMembers.length > 0);
    }
  } else {
    geminiUnavailableReason =
      'GEMINI_API_KEY is not configured. Executed deterministic Food Intelligence Agent workflow.';
    state.plan = buildDefaultPlan(input);
    await runDeterministicWorkflow(input, state);
    if (state.reflections.length === 0) {
      state.reflections = buildDeterministicReflections(state);
    }
    agentSummary = buildDeterministicSummary(state, selectedMembers.length > 0);
  }

  // Proactive budget-watch check when household context is present (never blocks analysis on error).
  if (input.userId && input.familyId && !state.budgetWatch) {
    try {
      const watch = await evaluateBudgetWatch(input.userId, input.familyId);
      if (watch.warningLevel === 'exceeded' || watch.warningLevel === 'projected_over') {
        state.budgetWatch = watch;
      }
    } catch {
      // Non-blocking budget check
    }
  }

  // Phase 2 Verifier step: second Gemini call (or rule-based fallback) checks final summary vs tool outputs.
  const remainingForVerifierMs = Math.max(0, AGENT_GLOBAL_DEADLINE_MS - (Date.now() - runStartedAt));
  const { finalSummary, verification } = await verifyAgentSummary(
    agentSummary,
    state,
    selectedMembers.length > 0,
    orchestrationMode === 'gemini_agent' ? remainingForVerifierMs : 0,
    input.aiClient
  );
  agentSummary = finalSummary;
  state.verification = verification;

  const missingInformationWarnings: string[] = [];
  if (state.product) {
    if (state.ifctMatchNote) {
      missingInformationWarnings.push(state.ifctMatchNote);
    }
    if (!state.product.ingredientsText) {
      missingInformationWarnings.push(
        'Ingredients list is unavailable. Scan the label via OCR or enter ingredients manually for full allergen checking.'
      );
    }
    if (state.nutritionalAnalysis && state.nutritionalAnalysis.missingNutrients.length > 0) {
      missingInformationWarnings.push(
        `Missing ${state.nutritionalAnalysis.missingNutrients.join(', ')} values.`
      );
    }
    if (state.product.source === 'manual_entry' && !state.product.selectedFromDropdown) {
      missingInformationWarnings.push(
        'This item has NOT been verified through Open Food Facts.'
      );
    }
  }

  return {
    taskType: input.taskType,
    orchestrationMode,
    modelUsed,
    geminiUnavailableReason,
    productFound: state.productFound,
    product: state.product,
    ingredientAnalysis: state.ingredientAnalysis,
    nutritionalAnalysis: state.nutritionalAnalysis,
    familyCompatibility: state.familyCompatibility,
    memberCompatibility: state.memberCompatibility,
    groupSummary: state.groupSummary,
    alternatives: state.alternatives,
    comparisonItems: input.taskType === 'compare_products' ? state.comparisonItems : undefined,
    keyDifferences: input.taskType === 'compare_products' ? state.keyDifferences : undefined,
    needsOcrOrManualFallback: input.taskType === 'compare_products' ? false : !state.productFound,
    needsManualCorrection: Boolean(state.product && !state.product.ingredientsText),
    clarificationRequest: state.clarificationRequest ?? null,
    plan: state.plan,
    reflections: state.reflections,
    verification: state.verification,
    pendingActions: state.pendingActions,
    budgetWatch: state.budgetWatch ?? null,
    agentStats: {
      totalDurationMs: Math.max(1, Date.now() - runStartedAt),
      turnsUsed: state.stats.turnsUsed,
      geminiCallsCount: state.stats.geminiCallsCount,
      toolCallsCount: state.executionLogs.length,
      promptTokens: state.stats.promptTokens,
      completionTokens: state.stats.completionTokens,
      totalTokens: state.stats.totalTokens,
    },
    missingInformationWarnings,
    agentSummary,
    executionLogs: state.executionLogs,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Runs multi-product side-by-side comparison (`compare_products`) through the unified
 * Food Intelligence Agent loop (Plan -> Act -> Observe -> Reflect -> Policy Guard -> Verifier)
 * and formats the result as an `AgentComparisonReport`.
 *
 * @param products - Array of 2–4 normalized products to compare.
 * @param familyMember - Optional selected family member for compatibility screening.
 * @param context - Optional authorized household context (`userId`, `familyId`).
 * @returns Complete `AgentComparisonReport` with per-item results, differences, and trace logs.
 */
export async function runFoodComparisonAgent(
  products: ProductData[],
  familyMemberOrMembers: FamilyMemberRecord | FamilyMemberRecord[] | null,
  context?: { userId?: string | null; familyId?: string | null }
): Promise<AgentComparisonReport> {
  const members = Array.isArray(familyMemberOrMembers)
    ? familyMemberOrMembers
    : familyMemberOrMembers
      ? [familyMemberOrMembers]
      : [];

  const report = await runFoodIntelligenceAgent({
    taskType: 'compare_products',
    comparisonProducts: products,
    familyMember: members[0] ?? null,
    familyMembers: members,
    userId: context?.userId ?? null,
    familyId: context?.familyId ?? null,
  });

  const items = report.comparisonItems ?? [];
  // Compute winner deterministically if comparison items exist
  const nutriGradeRank: Record<string, number> = { A: 5, B: 4, C: 3, D: 2, E: 1 };
  let winnerIndex: number | null = items.length >= 2 ? 0 : null;
  let winnerReason: string | null = null;
  if (items.length >= 2 && winnerIndex !== null) {
    const score = (it: (typeof items)[number]) => ({
      conflicts: it.groupSummary?.conflictCount ?? (it.familyCompatibility?.status === 'CONFLICT' ? 1 : 0),
      cautions:
        it.groupSummary?.cautionCount ?? (it.familyCompatibility?.status === 'CAUTION_INCOMPLETE_DATA' ? 1 : 0),
      grade: it.product.nutriScore ? (nutriGradeRank[it.product.nutriScore] ?? 0) : 0,
      concerns: it.nutritionalAnalysis.concerns.length,
    });
    let best = score(items[0]);
    for (let i = 1; i < items.length; i++) {
      const c = score(items[i]);
      if (
        c.conflicts < best.conflicts ||
        (c.conflicts === best.conflicts &&
          (c.cautions < best.cautions ||
            (c.cautions === best.cautions &&
              (c.grade > best.grade || (c.grade === best.grade && c.concerns < best.concerns)))))
      ) {
        best = c;
        winnerIndex = i;
      }
    }
    const wProd = items[winnerIndex].product;
    winnerReason =
      members.length > 0
        ? `Best overall: ${wProd.name} (${best.conflicts} of ${members.length} member conflict(s), ${best.concerns} nutrition concern(s)).`
        : `Best nutrition profile: ${wProd.name} (${best.concerns} nutrition concern(s)).`;
  }

  return {
    orchestrationMode: report.orchestrationMode,
    modelUsed: report.modelUsed,
    geminiUnavailableReason: report.geminiUnavailableReason,
    memberId: members[0]?.id ?? null,
    memberName: members.length > 1 ? members.map((m) => m.name).join(', ') : (members[0]?.name ?? null),
    memberIds: members.map((m) => m.id),
    memberNames: members.map((m) => m.name),
    winnerIndex,
    winnerReason,
    items,
    keyDifferences: report.keyDifferences ?? [],
    plan: report.plan,
    reflections: report.reflections,
    verification: report.verification,
    agentStats: report.agentStats,
    agentSummary: report.agentSummary,
    executionLogs: report.executionLogs,
    timestamp: report.timestamp,
  };
}

/**
 * Extracts packaging label fields using the Food Intelligence Agent's `scan_label_image` tool
 * so OCR scanning shares the unified agent tool execution path and execution logs.
 *
 * @param input - Uploaded label image (`imageBase64`, `mimeType`) and optional user ID.
 * @returns Normalized `OcrExtractionResult` + `executionLogs`, or an HTTP error status.
 */
export async function runOcrLabelExtractionAgent(input: {
  imageBase64?: string;
  mimeType?: string;
  userId?: string | null;
}): Promise<
  | { ok: true; extraction: OcrExtractionResult; executionLogs: AgentToolLog[] }
  | { ok: false; statusCode: 400 | 500 | 503; error: string; executionLogs: AgentToolLog[] }
> {
  const state: AgentExecutionState = {
    product: null,
    productFound: false,
    ingredientAnalysis: null,
    nutritionalAnalysis: null,
    familyCompatibility: null,
    memberCompatibility: [],
    groupSummary: null,
    alternatives: null,
    comparisonDrafts: [],
    comparisonItems: [],
    keyDifferences: [],
    pendingActions: [],
    stats: {
      turnsUsed: 0,
      geminiCallsCount: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
    ocrExtraction: null,
    ocrError: null,
    executionLogs: [],
    ifctMatchNote: null,
    plan: ['Scan attached packaging image using Gemini Vision OCR tool (`scan_label_image`).'],
    reflections: [],
  };

  await executeAgentTool(
    'scan_label_image',
    { reason: 'Extract structured label text and per-100g nutrients for user verification.' },
    {
      taskType: 'ocr_analysis',
      familyMember: null,
      userId: input.userId ?? null,
      labelImage:
        typeof input.imageBase64 === 'string' && typeof input.mimeType === 'string'
          ? { imageBase64: input.imageBase64, mimeType: input.mimeType }
          : null,
    },
    state
  );

  if (state.ocrExtraction) {
    return { ok: true, extraction: state.ocrExtraction, executionLogs: state.executionLogs };
  }

  return {
    ok: false,
    statusCode: state.ocrError?.statusCode ?? 400,
    error: state.ocrError?.error ?? 'Failed to extract label fields from image.',
    executionLogs: state.executionLogs,
  };
}
