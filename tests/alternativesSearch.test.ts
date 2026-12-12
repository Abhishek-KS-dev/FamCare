/**
 * Unit tests for alternatives search: manual-entry execution (no deferral), skipped-search
 * warning logging, unpackaged/Indian food fallbacks, empty-state counter formatting,
 * auto-load conditions, and relaxed/unscreened result labelling.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { findAndEvaluateAlternatives } from '../server/services/alternativeSearch.ts';
import { executeAgentTool } from '../server/services/agent/toolExecutor.ts';
import type { AgentExecutionState } from '../server/services/agent/types.ts';
import { evaluateAlternativeCandidates } from '../server/services/deterministicRules.ts';
import { runFoodIntelligenceAgent } from '../server/services/foodIntelligenceAgent.ts';
import type { FamilyMemberRecord, ProductData } from '../server/types.ts';
import {
  formatEmptyAlternativesReason,
  shouldAutoLoadAlternatives,
} from '../src/utils/alternativesHelpers.ts';

function makeProduct(over: Partial<ProductData> = {}): ProductData {
  return {
    id: over.id ?? 'p-1',
    barcode: over.barcode ?? null,
    name: over.name ?? 'Sweetened Peanut Laddu',
    brand: over.brand ?? null,
    category: over.category ?? 'Indian Sweets',
    categoriesTags: over.categoriesTags ?? [],
    ingredientsText: over.ingredientsText ?? 'Roasted peanuts, jaggery, ghee',
    allergensTags: over.allergensTags ?? [],
    additivesTags: over.additivesTags ?? [],
    nutriScore: over.nutriScore ?? null,
    imageUrl: null,
    quantity: '250 g',
    nutriments: over.nutriments ?? {
      energyKcal: 480,
      carbohydrates: 45,
      sugars: 28,
      protein: 10,
      fat: 26,
      saturatedFat: 7,
      sodium: 0.15,
      salt: 0.37,
      fiber: 3,
    },
    source: over.source ?? 'manual_entry',
    missingFields: [],
    offUrl: null,
  };
}

function makeMember(over: Partial<FamilyMemberRecord> = {}): FamilyMemberRecord {
  return {
    id: 'm-1',
    familyId: 'fam-1',
    userId: 'u-1',
    name: 'Aarav',
    age: 10,
    allergies: ['Peanut'],
    dietaryRestrictions: [],
    foodsToAvoid: [],
    nutritionalPreferences: [],
    conditions: [],
    autoAdded: {},
    notes: '',
    createdAt: '',
    updatedAt: '',
    ...over,
  };
}

test('Manual-entry conflict triggers real recommend_alternatives search (no deferred=true)', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const manualProduct = makeProduct({
      name: 'Peanut Chikki',
      source: 'manual_entry',
      ingredientsText: 'Peanuts, jaggery',
    });
    const peanutMember = makeMember({ allergies: ['Peanut'] });

    const report = await runFoodIntelligenceAgent({
      taskType: 'manual_analysis',
      providedProduct: manualProduct,
      familyMember: peanutMember,
      familyMembers: [peanutMember],
      requestAlternatives: false,
    });

    assert.equal(report.familyCompatibility?.status, 'CONFLICT');
    assert.ok(report.alternatives !== null, 'alternatives should be populated instead of deferred');
    const altLog = report.executionLogs.find((l) => l.toolName === 'recommend_alternatives');
    assert.ok(altLog, 'recommend_alternatives should appear in executionLogs');
    assert.equal((altLog.outputSummary as { deferred?: boolean }).deferred, undefined);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Skipped recommend_alternatives logs warning (never success) with honest message', async () => {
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
    stats: { turnsUsed: 0, geminiCallsCount: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    executionLogs: [],
    ifctMatchNote: null,
    plan: [],
    reflections: [],
  };

  const out = (await executeAgentTool(
    'recommend_alternatives',
    { reason: 'Test skip' },
    { taskType: 'manual_analysis', familyMember: null },
    state
  )) as { skipped?: boolean; message?: string };

  assert.equal(out.skipped, true);
  assert.ok(out.message?.includes('Alternatives not searched'));
  assert.equal(state.executionLogs.length, 1);
  assert.equal(state.executionLogs[0].status, 'warning');
});

test('findAndEvaluateAlternatives falls back to keywords, broader category, and IFCT for unpackaged foods', async () => {
  const queriesSeen: Array<{ query: string; categoryTag?: string | null }> = [];
  const mockOff = async (query: string, opts?: { categoryTag?: string | null }) => {
    queriesSeen.push({ query, categoryTag: opts?.categoryTag ?? null });
    if (query === 'grains') {
      return {
        queryUsed: query,
        products: [
          makeProduct({
            id: 'off-oats',
            barcode: '11112222',
            name: 'Organic Rolled Oats',
            source: 'open_food_facts',
            ingredientsText: 'Wholegrain rolled oats',
            nutriments: {
              energyKcal: 370,
              carbohydrates: 60,
              sugars: 1,
              protein: 13,
              fat: 7,
              saturatedFat: 1.2,
              sodium: 0.01,
              salt: 0.02,
              fiber: 10,
            },
          }),
        ],
      };
    }
    return { queryUsed: query, products: [] };
  };

  const baseRice = makeProduct({
    name: 'White Rice',
    category: 'Grains & Pulses',
    source: 'manual_entry',
    ingredientsText: 'White rice',
    nutriments: {
      energyKcal: 360,
      carbohydrates: 78,
      sugars: 2,
      protein: 6,
      fat: 1,
      saturatedFat: 0.3,
      sodium: 0.05,
      salt: 0.1,
      fiber: 1,
    },
  });

  const { alternatives } = await findAndEvaluateAlternatives(baseRice, [], {
    searchOffFn: mockOff,
  });

  // Unpackaged primary search must NOT send restrictive categoryTag
  assert.equal(queriesSeen[0].categoryTag, null);
  assert.ok(queriesSeen.some((q) => q.query === 'grains'));
  assert.ok(alternatives.candidatesEvaluated >= 1);
  assert.ok(alternatives.recommendations.some((r) => r.name === 'Organic Rolled Oats'));
});

test('Empty state helper includes all exclusion counters and auto-load helper runs only when alternatives is null', () => {
  const emptyText = formatEmptyAlternativesReason({
    queryUsed: 'rice',
    candidatesEvaluated: 12,
    excludedDueToConflict: 3,
    excludedNotHealthier: 8,
    flaggedIncompleteIngredients: 4,
    recommendations: [],
    safetyDisclaimer: '',
  });
  assert.ok(emptyText.includes('12 candidate(s) evaluated'));
  assert.ok(emptyText.includes('3 excluded due to allergy/dietary conflict'));
  assert.ok(emptyText.includes('8 excluded as not healthier'));
  assert.ok(emptyText.includes('4 had incomplete ingredients'));

  const baseReport = {
    taskType: 'manual_analysis' as const,
    orchestrationMode: 'deterministic_fallback' as const,
    modelUsed: 'deterministic',
    productFound: true,
    product: makeProduct(),
    ingredientAnalysis: null,
    nutritionalAnalysis: null,
    familyCompatibility: {
      memberId: 'm-1',
      memberName: 'Aarav',
      compatible: false,
      status: 'CONFLICT' as const,
      conflicts: [],
      warnings: [],
      checkedAgainst: {
        allergiesCount: 1,
        restrictionsCount: 0,
        avoidedFoodsCount: 0,
        preferencesCount: 0,
      },
      checkedRulesCount: 1,
      safetyNotice: '',
    },
    alternatives: null,
    missingInformationWarnings: [],
    needsManualCorrection: false,
    needsOcrOrManualFallback: false,
    agentSummary: '',
    plan: [],
    reflections: [],
    executionLogs: [],
    stats: { totalDurationMs: 1, turnsUsed: 1, geminiCallsCount: 0, toolCallsCount: 1, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    timestamp: new Date().toISOString(),
  };

  assert.equal(shouldAutoLoadAlternatives(baseReport), true);
  assert.equal(
    shouldAutoLoadAlternatives({
      ...baseReport,
      alternatives: {
        queryUsed: 'peanut',
        candidatesEvaluated: 0,
        excludedDueToConflict: 0,
        excludedNotHealthier: 0,
        flaggedIncompleteIngredients: 0,
        recommendations: [],
        safetyDisclaimer: '',
      },
    }),
    false
  );
});

test('Relaxed health comparison preserves conflict exclusions and ignoreProfileFilters labels results clearly', () => {
  const source = makeProduct({
    name: 'Plain Biscuit',
    ingredientsText: 'Wheat flour, sugar',
    nutriments: {
      energyKcal: 400,
      carbohydrates: 65,
      sugars: 5,
      protein: 8,
      fat: 12,
      saturatedFat: 2,
      sodium: 0.2,
      salt: 0.5,
      fiber: 4,
    },
  });
  const peanutCandidate = makeProduct({
    id: 'c-1',
    barcode: '999001',
    name: 'Peanut Cookie',
    ingredientsText: 'Wheat flour, roasted peanuts, sugar',
    nutriments: {
      energyKcal: 450,
      carbohydrates: 55,
      sugars: 20,
      protein: 7,
      fat: 20,
      saturatedFat: 6,
      sodium: 0.3,
      salt: 0.75,
      fiber: 2,
    },
  });
  const safeLessHealthy = makeProduct({
    id: 'c-2',
    barcode: '999002',
    name: 'Butter Cookie',
    ingredientsText: 'Wheat flour, butter, sugar',
    nutriments: {
      energyKcal: 460,
      carbohydrates: 60,
      sugars: 22,
      protein: 6,
      fat: 22,
      saturatedFat: 8,
      sodium: 0.35,
      salt: 0.8,
      fiber: 1.5,
    },
  });

  const member = makeMember({ allergies: ['Peanut'] });

  // 1. Relax health comparison -> Butter Cookie kept and labelled, Peanut Cookie STILL excluded
  const relaxed = evaluateAlternativeCandidates(
    source,
    [peanutCandidate, safeLessHealthy],
    [member],
    'cookie',
    { relaxHealthComparison: true }
  );
  assert.equal(relaxed.healthComparisonRelaxed, true);
  assert.equal(relaxed.profileScreeningSkipped, false);
  assert.equal(relaxed.excludedDueToConflict, 1);
  assert.equal(relaxed.recommendations.length, 1);
  assert.equal(relaxed.recommendations[0].name, 'Butter Cookie');
  assert.ok(relaxed.recommendations[0].reasons.some((r) => r.includes('Health comparison relaxed')));

  // 2. Ignore profile filters -> both kept, clearly marked not screened against the profile
  const unscreened = evaluateAlternativeCandidates(
    source,
    [peanutCandidate, safeLessHealthy],
    [member],
    'cookie',
    { relaxHealthComparison: true, ignoreProfileFilters: true }
  );
  assert.equal(unscreened.profileScreeningSkipped, true);
  assert.equal(unscreened.recommendations.length, 2);
  assert.ok(unscreened.recommendations[0].compatibilityNote.includes('Not screened against the profile'));
});
