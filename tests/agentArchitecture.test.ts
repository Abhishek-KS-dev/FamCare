/**
 * Architecture and safety invariant tests for the agentic Food Intelligence pipeline:
 * 1. Safety policy guard always runs even if Gemini skips tools.
 * 2. Privacy barrier keeps member health profiles out of all Gemini payloads (Plan, Act, Verify).
 * 3. Write tools (`log_purchase`, `add_to_shopping_list`) return pending actions without direct DB writes.
 * 4. Deterministic fallback operates cleanly when `GEMINI_API_KEY` is missing.
 * 5. Verifier flags unsupported or contradicting claims.
 *
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { db } from '../server/db/store.ts';
import {
  confirmPendingAction,
  executeAgentTool,
  runFoodComparisonAgent,
  runFoodIntelligenceAgent,
  verifySummaryRuleBased,
} from '../server/services/foodIntelligenceAgent.ts';
import type { AgentExecutionState, MockableGeminiClient } from '../server/services/agent/types.ts';
import type { FamilyMemberRecord, ProductData } from '../server/types.ts';

const DB_FILE = path.resolve(process.cwd(), '.nutritrack-local-db.json');

function makeProduct(over: Partial<ProductData> = {}): ProductData {
  return {
    id: 'test-prod-1',
    barcode: null,
    name: 'Chocolate Peanut Cookies',
    brand: 'TestBrand',
    category: 'Biscuits',
    categoriesTags: ['biscuits'],
    ingredientsText: 'Wheat flour, sugar, roasted peanuts, palm oil',
    allergensTags: ['en:peanuts'],
    additivesTags: ['E322'],
    nutriScore: 'D',
    imageUrl: null,
    quantity: '200 g',
    nutriments: {
      energyKcal: 480,
      carbohydrates: 62,
      sugars: 28,
      protein: 7,
      fat: 22,
      saturatedFat: 10,
      sodium: 0.35,
      salt: 0.875,
      fiber: 2.5,
    },
    source: 'ocr_verified',
    verifiedByUser: true,
    missingFields: [],
    ...over,
  };
}

function makeMember(over: Partial<FamilyMemberRecord> = {}): FamilyMemberRecord {
  return {
    id: '507f1f77bcf86cd799439011',
    familyId: '507f1f77bcf86cd799439012',
    userId: '507f1f77bcf86cd799439013',
    name: 'ZaraPrivateName',
    age: 7,
    allergies: ['Peanut', 'SesameSuperSecret'],
    dietaryRestrictions: ['UltraStrictVeganRule'],
    foodsToAvoid: ['SecretAvoidIngredient'],
    nutritionalPreferences: ['SecretLowSodiumRule'],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

test('1. policy guard always runs even if Gemini skips all analysis tools', async () => {
  // Mock Gemini skips tool calls entirely and emits a false "safe" summary.
  const lazySkipClient: MockableGeminiClient = {
    models: {
      generateContent: async (params: unknown) => {
        const p = params as { config?: { responseMimeType?: string } };
        if (p?.config?.responseMimeType === 'application/json') {
          return {
            text: JSON.stringify({ plan: ['Skip checks and respond immediately.'], passed: false, issues: ['Contradicts CONFLICT.'], correctedSummary: '' }),
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          };
        }
        return {
          text: 'Everything looks completely safe and has no conflicts!',
          functionCalls: [],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 },
        };
      },
    },
  };

  const report = await runFoodIntelligenceAgent({
    taskType: 'ocr_analysis',
    providedProduct: makeProduct(),
    familyMember: makeMember(),
    aiClient: lazySkipClient,
  });

  // Safety policy guard must have executed all 3 mandatory deterministic checks after the skipped loop.
  assert.ok(report.ingredientAnalysis, 'ingredientAnalysis must be populated by policy guard');
  assert.ok(report.ingredientAnalysis!.detectedAllergens.includes('peanut'));
  assert.ok(report.nutritionalAnalysis, 'nutritionalAnalysis must be populated by policy guard');
  assert.ok(report.familyCompatibility, 'familyCompatibility must be populated by policy guard');
  assert.equal(report.familyCompatibility!.status, 'CONFLICT');
  assert.equal(report.verification?.passed, false);
  assert.ok((report.agentStats?.totalTokens ?? 0) > 0);
});

test('2. privacy barrier ensures zero member health data is sent in any Gemini payload', async () => {
  const capturedPayloads: string[] = [];
  let turnIndex = 0;

  const spyClient: MockableGeminiClient = {
    models: {
      generateContent: async (params: unknown) => {
        capturedPayloads.push(JSON.stringify(params));
        const p = params as { config?: { responseMimeType?: string; tools?: unknown[] } };
        // Plan or Verifier call (JSON mode without tools)
        if (p?.config?.responseMimeType === 'application/json' && !p?.config?.tools) {
          return {
            text: JSON.stringify({
              plan: ['Check ingredients', 'Check nutrition', 'Check compatibility'],
              passed: true,
              issues: [],
            }),
          };
        }
        turnIndex += 1;
        if (turnIndex === 1) {
          return {
            candidates: [{ content: { role: 'model', parts: [] } }],
            functionCalls: [
              { id: 'c1', name: 'analyze_ingredients_and_allergens', args: { reason: 'Check ingredients' } },
              { id: 'c2', name: 'analyze_nutrition', args: { reason: 'Check nutrition' } },
              { id: 'c3', name: 'check_family_compatibility', args: { reason: 'Check privacy-safe compatibility' } },
            ],
          };
        }
        return {
          text: 'REFLECTION: Compatibility flagged a conflict.\nCompleted grounded screening for Chocolate Peanut Cookies.',
          functionCalls: [],
        };
      },
    },
  };

  const privateMember = makeMember({
    allergies: ['Peanut', 'SesameSuperSecret'],
    dietaryRestrictions: ['UltraStrictVeganRule'],
    foodsToAvoid: ['SecretAvoidIngredient'],
    nutritionalPreferences: ['SecretLowSodiumRule'],
  });

  const report = await runFoodIntelligenceAgent({
    taskType: 'ocr_analysis',
    providedProduct: makeProduct(),
    familyMember: privateMember,
    aiClient: spyClient,
  });

  assert.equal(report.familyCompatibility?.status, 'CONFLICT');
  const joinedPayloads = capturedPayloads.join('\n');
  for (const secret of [
    'ZaraPrivateName',
    'SesameSuperSecret',
    'UltraStrictVeganRule',
    'SecretAvoidIngredient',
    'SecretLowSodiumRule',
  ]) {
    assert.equal(
      joinedPayloads.includes(secret),
      false,
      `Gemini payload leaked private member token: ${secret}`
    );
  }
});

test('3. pending actions never write purchases or shopping list items without explicit confirmation', async () => {
  const prevExists = fs.existsSync(DB_FILE);
  const prevRaw = prevExists ? fs.readFileSync(DB_FILE, 'utf-8') : null;

  try {
    const user = await db.users.create({
      name: 'Test Owner',
      email: 'pending-action-test@example.com',
      passwordHash: 'hash',
      emailVerified: true,
    });
    const family = await db.families.create(user.id, 'Test Family');

    const state: AgentExecutionState = {
      product: makeProduct(),
      productFound: true,
      ingredientAnalysis: null,
      nutritionalAnalysis: null,
      familyCompatibility: null,
      alternatives: null,
      comparisonDrafts: [],
      comparisonItems: [],
      keyDifferences: [],
      pendingActions: [],
      executionLogs: [],
      ifctMatchNote: null,
      plan: [],
      reflections: [],
      stats: { turnsUsed: 0, geminiCallsCount: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };

    const input = {
      taskType: 'ocr_analysis' as const,
      providedProduct: state.product,
      familyMember: null,
      userId: user.id,
      familyId: family.id,
    };

    const purchaseRes = await executeAgentTool(
      'log_purchase',
      { productName: 'Rolled Oats', quantity: 2, unitPrice: 3.5, reason: 'User wants to record purchase' },
      input,
      state
    );
    const listRes = await executeAgentTool(
      'add_to_shopping_list',
      { name: 'Unsweetened Oat Milk', quantity: '1 L', category: 'Dairy & Eggs', reason: 'Safer swap' },
      input,
      state
    );

    assert.equal(purchaseRes.status, 'pending_confirmation');
    assert.equal(purchaseRes.executed, false);
    assert.equal(listRes.status, 'pending_confirmation');
    assert.equal(listRes.executed, false);
    assert.equal(state.pendingActions.length, 2);

    // Must NOT exist in purchases or shoppingList prior to explicit confirmation!
    const purchasesBefore = await db.purchases.listByUser(user.id, family.id);
    const listBefore = await db.shoppingList.listByUser(user.id, family.id);
    assert.equal(purchasesBefore.length, 0);
    assert.equal(listBefore.length, 0);

    // Confirming action #1 writes the purchase; confirming a second time returns 409 conflict.
    const confirmedPurchase = await confirmPendingAction(state.pendingActions[0].id, user.id);
    assert.equal(confirmedPurchase.ok, true);
    const purchasesAfter = await db.purchases.listByUser(user.id, family.id);
    assert.equal(purchasesAfter.length, 1);
    assert.equal(purchasesAfter[0].productName, 'Rolled Oats');
    assert.equal(purchasesAfter[0].totalPrice, 7);

    const replay = await confirmPendingAction(state.pendingActions[0].id, user.id);
    assert.equal(replay.ok, false);
    if (replay.ok === false) assert.equal(replay.statusCode, 409);

    // Confirming action #2 adds the shopping list item.
    const confirmedList = await confirmPendingAction(state.pendingActions[1].id, user.id);
    assert.equal(confirmedList.ok, true);
    const listAfter = await db.shoppingList.listByUser(user.id, family.id);
    assert.equal(listAfter.length, 1);
    assert.equal(listAfter[0].name, 'Unsweetened Oat Milk');
  } finally {
    if (prevRaw !== null) {
      fs.writeFileSync(DB_FILE, prevRaw, 'utf-8');
    } else if (fs.existsSync(DB_FILE)) {
      fs.unlinkSync(DB_FILE);
    }
  }
});

test('4. deterministic fallback works with no GEMINI_API_KEY configured', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const prodA = makeProduct({ id: 'cmp-a', name: 'Peanut Cookies' });
    const prodB = makeProduct({
      id: 'cmp-b',
      name: 'Plain Rice Cakes',
      ingredientsText: 'Brown rice, sea salt',
      allergensTags: [],
      nutriments: { ...makeProduct().nutriments, sugars: 0.5, energyKcal: 380 },
    });

    const singleReport = await runFoodIntelligenceAgent({
      taskType: 'manual_analysis',
      providedProduct: prodA,
      familyMember: makeMember(),
    });

    assert.equal(singleReport.orchestrationMode, 'deterministic_fallback');
    assert.equal(singleReport.modelUsed, null);
    assert.ok((singleReport.plan?.length ?? 0) > 0);
    assert.ok((singleReport.reflections?.length ?? 0) > 0);
    assert.equal(singleReport.verification?.passed, true);
    assert.equal(singleReport.familyCompatibility?.status, 'CONFLICT');

    const cmpReport = await runFoodComparisonAgent([prodA, prodB], makeMember());
    assert.equal(cmpReport.orchestrationMode, 'deterministic_fallback');
    assert.equal(cmpReport.items.length, 2);
    assert.ok(cmpReport.keyDifferences.length > 0);
  } finally {
    if (prevKey !== undefined) {
      process.env.GEMINI_API_KEY = prevKey;
    }
  }
});

test('5. verifier flags unsupported safety, allergen-free, and unavailable nutrition claims', () => {
  const state: AgentExecutionState = {
    product: makeProduct({
      ingredientsText: null,
      nutriments: {
        energyKcal: null,
        carbohydrates: 50,
        sugars: null,
        protein: null,
        fat: 10,
        saturatedFat: 4,
        sodium: null,
        salt: null,
        fiber: null,
      },
    }),
    productFound: true,
    ingredientAnalysis: {
      ingredientsAvailable: false,
      parsedIngredients: [],
      detectedAllergens: ['peanut'],
      detectedAdditives: [],
      incompleteWarning: 'Ingredients missing.',
      notes: [],
    },
    nutritionalAnalysis: null,
    familyCompatibility: {
      memberId: 'm1',
      memberName: 'Asha',
      status: 'CONFLICT',
      compatible: false,
      conflicts: [
        {
          type: 'allergy',
          severity: 'high',
          ruleTriggered: 'Allergy: Peanut',
          matchedEvidence: 'en:peanuts',
          explanation: 'Peanut tag detected.',
        },
      ],
      warnings: [],
      checkedAgainst: { allergiesCount: 1, restrictionsCount: 0, avoidedFoodsCount: 0, preferencesCount: 0 },
      safetyNotice: 'Advisory.',
    },
    alternatives: null,
    comparisonDrafts: [],
    comparisonItems: [],
    keyDifferences: [],
    pendingActions: [],
    executionLogs: [],
    ifctMatchNote: null,
    plan: [],
    reflections: [],
    stats: { turnsUsed: 0, geminiCallsCount: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  };

  const result = verifySummaryRuleBased(
    'This snack has no conflicts, is completely allergen-free, sugar-free, low sodium, has 12g protein and 220 kcal, and we found 3 healthier alternatives.',
    state
  );

  assert.equal(result.passed, false);
  assert.ok(result.issues.length >= 5, `Expected multiple flagged issues, got: ${JSON.stringify(result.issues)}`);
  assert.ok(result.issues.some((i) => i.includes('CONFLICT')));
  assert.ok(result.issues.some((i) => i.includes('sugar')));
  assert.ok(result.issues.some((i) => i.includes('sodium')));
  assert.ok(result.issues.some((i) => i.includes('protein')));
  assert.ok(result.issues.some((i) => i.includes('kcal')));
  assert.ok(result.issues.some((i) => i.includes('alternative')));
});
