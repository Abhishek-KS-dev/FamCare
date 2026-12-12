/**
 * Unit tests for multi-member screening types, route member authorization (`memberIds` + legacy `memberId`),
 * deterministic group compatibility checks (`groupSummary`), and multi-member alternatives ranking.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { db } from '../server/db/store.ts';
import { MAX_SCREENING_MEMBERS, resolveAuthorizedMembers } from '../server/routes/agent.routes.ts';
import {
  checkMultiMemberCompatibilityDeterministic,
  evaluateAlternativeCandidates,
} from '../server/services/deterministicRules.ts';
import {
  runFoodComparisonAgent,
  runFoodIntelligenceAgent,
} from '../server/services/foodIntelligenceAgent.ts';
import { executeAgentTool } from '../server/services/agent/toolExecutor.ts';
import type { AgentExecutionState, MockableGeminiClient } from '../server/services/agent/types.ts';
import type { FamilyMemberRecord, ProductData } from '../server/types.ts';
import {
  clearMemberSelection,
  formatScreeningTriggerLabel,
  LEGACY_MEMBER_STORAGE_KEYS,
  loadPersistedMemberIds,
  MEMBER_SELECTION_STORAGE_PREFIX,
  savePersistedMemberIds,
  selectAllMembers,
  toggleMemberSelection,
} from '../src/utils/memberSelection.ts';

function makeMember(over: Partial<FamilyMemberRecord>): FamilyMemberRecord {
  return {
    id: 'm-1',
    familyId: 'fam-1',
    userId: 'u-1',
    name: 'Member',
    age: 30,
    allergies: [],
    dietaryRestrictions: [],
    foodsToAvoid: [],
    nutritionalPreferences: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

function makeProduct(over: Partial<ProductData> = {}): ProductData {
  return {
    id: 'prod-1',
    barcode: '11111111',
    name: 'Sweet Biscuit',
    brand: 'TestCo',
    category: 'Biscuits',
    categoriesTags: ['biscuits'],
    ingredientsText: 'Wheat flour, sugar, palm oil, milk powder',
    allergensTags: ['en:gluten', 'en:milk'],
    additivesTags: [],
    nutriScore: 'D',
    imageUrl: null,
    quantity: '100 g',
    nutriments: {
      energyKcal: 460,
      carbohydrates: 65,
      sugars: 25,
      protein: 6,
      fat: 18,
      saturatedFat: 8,
      sodium: 0.5,
      salt: 1.25,
      fiber: 2,
    },
    source: 'open_food_facts',
    missingFields: [],
    ...over,
  };
}

test('checkMultiMemberCompatibilityDeterministic surfaces any member conflict in groupSummary and sorts conflicts first', () => {
  const safeMember = makeMember({ id: 'm-safe', name: 'Asha' });
  const milkAllergic = makeMember({ id: 'm-milk', name: 'Manu', allergies: ['Milk'] });
  const incompleteProduct = makeProduct({ ingredientsText: null, allergensTags: [] });

  const product = makeProduct();
  const res = checkMultiMemberCompatibilityDeterministic(product, [safeMember, milkAllergic]);

  assert.equal(res.memberCompatibility.length, 2);
  // Conflicts must be sorted first regardless of input order
  assert.equal(res.memberCompatibility[0].memberId, 'm-milk');
  assert.equal(res.memberCompatibility[0].status, 'CONFLICT');
  assert.equal(res.memberCompatibility[1].memberId, 'm-safe');
  assert.equal(res.memberCompatibility[1].status, 'NO_KNOWN_CONFLICTS_FOUND');

  assert.deepEqual(res.groupSummary, {
    totalMembers: 2,
    conflictCount: 1,
    cautionCount: 0,
    clearCount: 1,
    worstStatus: 'CONFLICT',
    membersWithConflicts: ['m-milk'],
  });
  assert.equal(res.worstResult?.memberId, 'm-milk');
  assert.equal(res.worstResult?.status, 'CONFLICT');

  // When ingredients are missing for a member with no metadata conflict, caution is surfaced
  const cautionRes = checkMultiMemberCompatibilityDeterministic(incompleteProduct, [safeMember]);
  assert.equal(cautionRes.groupSummary?.worstStatus, 'CAUTION_INCOMPLETE_DATA');
  assert.equal(cautionRes.groupSummary?.cautionCount, 1);
});

test('evaluateAlternativeCandidates ranks by compatible member count and falls back to partial matches when needed', () => {
  const source = makeProduct();
  const peanutMember = makeMember({ id: 'm-1', name: 'Aarav', allergies: ['Peanut'] });
  const milkMember = makeMember({ id: 'm-2', name: 'Diya', allergies: ['Milk'] });

  const safeForAll = makeProduct({
    id: 'alt-all',
    barcode: '2222',
    name: 'Oat Crackers',
    ingredientsText: 'Oats, sunflower oil, salt',
    allergensTags: [],
    nutriments: { ...source.nutriments, sugars: 2, saturatedFat: 1.5, sodium: 0.2, fiber: 7 },
    nutriScore: 'A',
  });

  const safeForOneOnly = makeProduct({
    id: 'alt-partial',
    barcode: '3333',
    name: 'Butter Oat Biscuits',
    ingredientsText: 'Oats, butter, milk, salt',
    allergensTags: ['en:milk'],
    nutriments: { ...source.nutriments, sugars: 4, saturatedFat: 3, sodium: 0.2, fiber: 6 },
    nutriScore: 'B',
  });

  // Case 1: full group match exists -> partial match is excluded
  const fullResult = evaluateAlternativeCandidates(
    source,
    [safeForOneOnly, safeForAll],
    [peanutMember, milkMember],
    'biscuits'
  );
  assert.equal(fullResult.hasFullGroupMatch, true);
  assert.equal(fullResult.recommendations.length, 1);
  assert.equal(fullResult.recommendations[0].name, 'Oat Crackers');
  assert.equal(fullResult.recommendations[0].compatibleMemberCount, 2);
  assert.equal(fullResult.recommendations[0].totalMembersChecked, 2);
  assert.equal(fullResult.excludedDueToConflict, 1);

  // Case 2: NO full group match exists -> partial matches returned, ranked by compatibleMemberCount, naming conflicting members
  const safeForNone = makeProduct({
    id: 'alt-none',
    barcode: '4444',
    name: 'Peanut Milk Bar',
    ingredientsText: 'Oats, peanut, milk',
    allergensTags: ['en:peanuts', 'en:milk'],
    nutriments: { ...source.nutriments, sugars: 3, saturatedFat: 2, sodium: 0.2, fiber: 6 },
    nutriScore: 'B',
  });

  const partialResult = evaluateAlternativeCandidates(
    source,
    [safeForNone, safeForOneOnly],
    [peanutMember, milkMember],
    'biscuits'
  );
  assert.equal(partialResult.hasFullGroupMatch, false);
  assert.equal(partialResult.recommendations.length, 2);
  assert.equal(partialResult.recommendations[0].name, 'Butter Oat Biscuits');
  assert.equal(partialResult.recommendations[0].compatibleMemberCount, 1);
  assert.deepEqual(partialResult.recommendations[0].conflictingMemberNames, ['Diya']);
  assert.equal(partialResult.recommendations[1].compatibleMemberCount, 0);
  assert.deepEqual(partialResult.recommendations[1].conflictingMemberNames, ['Aarav', 'Diya']);
});

test('resolveAuthorizedMembers supports legacy memberId, validates memberIds[], and rejects foreign/unknown/over-limit IDs', async () => {
  const dbPath = path.resolve(process.cwd(), '.nutritrack-local-db.json');
  const hadFile = fs.existsSync(dbPath);
  const originalDbRaw = hadFile ? fs.readFileSync(dbPath, 'utf-8') : null;

  try {
    const userA = await db.users.create({
      name: 'User A',
      email: `mm-a-${Date.now()}@example.com`,
      passwordHash: 'hash',
      currency: 'INR',
    });
    const userB = await db.users.create({
      name: 'User B',
      email: `mm-b-${Date.now()}@example.com`,
      passwordHash: 'hash',
      currency: 'INR',
    });

    const famA1 = await db.families.create(userA.id, 'Family A1');
    const famA2 = await db.families.create(userA.id, 'Family A2');
    const famB = await db.families.create(userB.id, 'Family B');

    const mA1 = await db.familyMembers.create({
      familyId: famA1.id,
      userId: userA.id,
      name: 'Manu',
      age: 30,
      allergies: ['Peanut'],
      dietaryRestrictions: [],
      foodsToAvoid: [],
      nutritionalPreferences: [],
    });
    const mA2 = await db.familyMembers.create({
      familyId: famA1.id,
      userId: userA.id,
      name: 'Sara',
      age: 28,
      allergies: [],
      dietaryRestrictions: ['Vegan'],
      foodsToAvoid: [],
      nutritionalPreferences: [],
    });
    const mOtherFamily = await db.familyMembers.create({
      familyId: famA2.id,
      userId: userA.id,
      name: 'Other Fam Member',
      age: 40,
      allergies: [],
      dietaryRestrictions: [],
      foodsToAvoid: [],
      nutritionalPreferences: [],
    });
    const mForeign = await db.familyMembers.create({
      familyId: famB.id,
      userId: userB.id,
      name: 'Foreign User Member',
      age: 35,
      allergies: [],
      dietaryRestrictions: [],
      foodsToAvoid: [],
      nutritionalPreferences: [],
    });

    // Legacy single familyMemberId still works
    const legacyRes = await resolveAuthorizedMembers({ familyMemberId: mA1.id }, userA.id);
    assert.equal(legacyRes.ok, true);
    if (legacyRes.ok) {
      assert.equal(legacyRes.members.length, 1);
      assert.equal(legacyRes.members[0].id, mA1.id);
    }

    // Multi-member array works
    const multiRes = await resolveAuthorizedMembers({ memberIds: [mA1.id, mA2.id] }, userA.id);
    assert.equal(multiRes.ok, true);
    if (multiRes.ok) {
      assert.equal(multiRes.members.length, 2);
      assert.equal(multiRes.familyId, famA1.id);
    }

    // Unknown ID rejected
    const unknownRes = await resolveAuthorizedMembers({ memberIds: [mA1.id, '64f000000000000000000123'] }, userA.id);
    assert.equal(unknownRes.ok, false);
    if (unknownRes.ok === false) assert.equal(unknownRes.statusCode, 403);

    // Foreign user member ID rejected
    const foreignRes = await resolveAuthorizedMembers({ memberIds: [mForeign.id] }, userA.id);
    assert.equal(foreignRes.ok, false);
    if (foreignRes.ok === false) assert.equal(foreignRes.statusCode, 403);

    // Cross-family member ID rejected
    const crossFamRes = await resolveAuthorizedMembers({ memberIds: [mA1.id, mOtherFamily.id] }, userA.id);
    assert.equal(crossFamRes.ok, false);
    if (crossFamRes.ok === false) assert.equal(crossFamRes.statusCode, 403);

    // > 10 members rejected with 400
    const tooMany = Array.from({ length: MAX_SCREENING_MEMBERS + 1 }, () => mA1.id);
    const limitRes = await resolveAuthorizedMembers({ memberIds: tooMany }, userA.id);
    assert.equal(limitRes.ok, false);
    if (limitRes.ok === false) assert.equal(limitRes.statusCode, 400);
  } finally {
    if (originalDbRaw !== null) {
      fs.writeFileSync(dbPath, originalDbRaw, 'utf-8');
    } else if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
  }
});

test('Policy guard runs check_family_compatibility for ALL selected members when Gemini skips it, and never leaks names/health data', async () => {
  const peanutMember = makeMember({
    id: 'm-p1',
    name: 'AaravSecretName',
    allergies: ['Peanut'],
    dietaryRestrictions: ['Vegan'],
    foodsToAvoid: ['ForbiddenIngredientXYZ'],
  });
  const safeMember = makeMember({
    id: 'm-p2',
    name: 'DiyaSecretName',
    allergies: ['Shellfish'],
    dietaryRestrictions: ['Halal'],
  });

  const biscuit = makeProduct({
    name: 'Golden Oat Biscuit',
    ingredientsText: 'Wheat flour, roasted peanuts, sugar, milk powder, ForbiddenIngredientXYZ',
    allergensTags: ['en:peanuts', 'en:milk'],
  });

  const geminiPayloads: unknown[] = [];
  const skippingMockAi: MockableGeminiClient = {
    models: {
      generateContent: async (params: unknown) => {
        geminiPayloads.push(params);
        // Simulate Gemini returning plain text directly without calling check_family_compatibility!
        return {
          text: JSON.stringify({
            plan: ['Check product'],
            passed: true,
            issues: [],
            correctedSummary: 'Product evaluated.',
          }),
        };
      },
    },
  };

  const report = await runFoodIntelligenceAgent({
    taskType: 'manual_analysis',
    providedProduct: biscuit,
    familyMember: peanutMember,
    familyMembers: [peanutMember, safeMember],
    aiClient: skippingMockAi,
  });

  // Policy guard must have populated all 2 members with AaravSecretName (CONFLICT) first
  assert.equal(report.memberCompatibility?.length, 2);
  assert.equal(report.groupSummary?.totalMembers, 2);
  assert.equal(report.groupSummary?.conflictCount, 1);
  assert.equal(report.groupSummary?.clearCount, 1);
  assert.equal(report.groupSummary?.worstStatus, 'CONFLICT');
  assert.deepEqual(report.groupSummary?.membersWithConflicts, ['m-p1']);
  assert.equal(report.familyCompatibility?.memberId, 'm-p1');
  assert.equal(report.familyCompatibility?.status, 'CONFLICT');

  // Privacy invariant: zero member names or private profile items in any Gemini payload
  const serialized = JSON.stringify(geminiPayloads).toLowerCase();
  for (const forbidden of [
    'aaravsecretname',
    'diyasecretname',
    'vegan',
    'shellfish',
    'halal',
    'forbiddeningredientxyz',
  ]) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `Found forbidden private string "${forbidden}" in Gemini payload`
    );
  }
});

test('runFoodIntelligenceAgent handles 0 members selected and runFoodComparisonAgent picks fewest-conflict winner across multiple members', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const productA = makeProduct({
      id: 'cmp-a',
      name: 'Peanut Chikki',
      ingredientsText: 'Peanuts, jaggery',
      allergensTags: ['en:peanuts'],
      nutriScore: 'C',
    });
    const productB = makeProduct({
      id: 'cmp-b',
      name: 'Plain Oats Porridge',
      ingredientsText: 'Rolled oats, water',
      allergensTags: [],
      nutriScore: 'A',
      nutriments: { ...makeProduct().nutriments, sugars: 1, saturatedFat: 1, sodium: 0.05, fiber: 8 },
    });

    // 1. Zero members selected path
    const noMemberReport = await runFoodIntelligenceAgent({
      taskType: 'manual_analysis',
      providedProduct: productB,
      familyMember: null,
      familyMembers: [],
    });
    assert.equal(noMemberReport.familyCompatibility, null);
    assert.deepEqual(noMemberReport.memberCompatibility, []);
    assert.equal(noMemberReport.groupSummary, null);

    // 2. Multi-member comparison picks productB (0 conflicts vs 1 conflict)
    const m1 = makeMember({ id: 'm-1', name: 'Aarav', allergies: ['Peanut'] });
    const m2 = makeMember({ id: 'm-2', name: 'Sara', dietaryRestrictions: [] });
    const comparison = await runFoodComparisonAgent([productA, productB], [m1, m2]);

    assert.equal(comparison.winnerIndex, 1);
    assert.ok(comparison.winnerReason?.includes('Plain Oats Porridge'));
    assert.equal(comparison.items[0].memberCompatibility?.length, 2);
    assert.equal(comparison.items[0].groupSummary?.conflictCount, 1);
    assert.equal(comparison.items[1].groupSummary?.conflictCount, 0);
    assert.deepEqual(comparison.memberIds, ['m-1', 'm-2']);
    assert.deepEqual(comparison.memberNames, ['Aarav', 'Sara']);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Multi-member selector helpers handle toggling, All, Clear, labels, persistence, and legacy single-member migration', () => {
  const familyMembers = [
    { id: 'm1', name: 'manu' },
    { id: 'm2', name: 'anu' },
    { id: 'm3', name: 'ravi' },
    { id: 'm4', name: 'sara' },
  ];

  const labelFor = (ids: string[]) =>
    formatScreeningTriggerLabel(
      familyMembers.filter((m) => ids.includes(m.id)),
      familyMembers.length
    );

  // Selecting several, All, and Clear
  let selected: string[] = [];
  selected = toggleMemberSelection(selected, 'm1');
  selected = toggleMemberSelection(selected, 'm2');
  selected = toggleMemberSelection(selected, 'm3');
  assert.deepEqual(selected, ['m1', 'm2', 'm3']);
  assert.equal(labelFor(selected), 'manu +2');

  selected = toggleMemberSelection(selected, 'm2');
  assert.deepEqual(selected, ['m1', 'm3']);
  assert.equal(labelFor(selected), 'manu +1');

  selected = selectAllMembers(familyMembers);
  assert.deepEqual(selected, ['m1', 'm2', 'm3', 'm4']);
  assert.equal(labelFor(selected), 'All (4)');

  selected = clearMemberSelection();
  assert.deepEqual(selected, []);
  assert.equal(labelFor(selected), 'None');
  assert.equal(labelFor(['m1']), 'manu');

  // Mock StorageLike for persistence & legacy migration test
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  // 1. Persisted per-family selection filters out stale IDs
  savePersistedMemberIds('fam-1', ['m1', 'm3', 'deleted-id'], mockStorage);
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), ['m1', 'm3']);

  // 2. Explicit empty selection stays empty (does not re-default to first member)
  savePersistedMemberIds('fam-1', [], mockStorage);
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), []);

  // 3. Migration from legacy single-member selection key when no multi-member key exists
  store.set(LEGACY_MEMBER_STORAGE_KEYS[0], 'm4');
  assert.deepEqual(loadPersistedMemberIds('fam-2', familyMembers, mockStorage), ['m4']);
  assert.equal(store.get(`${MEMBER_SELECTION_STORAGE_PREFIX}fam-2`), JSON.stringify(['m4']));

  // 4. Default to empty array when neither multi-member nor legacy key exists
  store.delete(LEGACY_MEMBER_STORAGE_KEYS[0]);
  assert.deepEqual(loadPersistedMemberIds('fam-3', familyMembers, mockStorage), []);
});

test('log_purchase pending action stores familyMemberId only when exactly 1 member is selected', async () => {
  const m1 = makeMember({ id: 'm1', name: 'Manu' });
  const m2 = makeMember({ id: 'm2', name: 'Anu' });
  const product = makeProduct({ name: 'Rolled Oats' });

  const makeState = (): AgentExecutionState => ({
    product,
    productFound: true,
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
  });

  // 1. Exactly one member selected
  const s1 = makeState();
  await executeAgentTool(
    'log_purchase',
    { productName: 'Rolled Oats', quantity: 1, unitPrice: 120 },
    { taskType: 'manual_analysis', providedProduct: product, familyMember: m1, familyMembers: [m1] },
    s1
  );
  assert.equal(s1.pendingActions[0].payload.familyMemberId, 'm1');
  assert.equal(s1.pendingActions[0].payload.familyMemberName, null);

  // 2. Multiple members selected -> familyMemberId null, familyMemberName 'Multiple members'
  const s2 = makeState();
  await executeAgentTool(
    'log_purchase',
    { productName: 'Rolled Oats', quantity: 1, unitPrice: 120 },
    { taskType: 'manual_analysis', providedProduct: product, familyMember: m1, familyMembers: [m1, m2] },
    s2
  );
  assert.equal(s2.pendingActions[0].payload.familyMemberId, null);
  assert.equal(s2.pendingActions[0].payload.familyMemberName, 'Multiple members');

  // 3. Zero members selected -> both null
  const s0 = makeState();
  await executeAgentTool(
    'log_purchase',
    { productName: 'Rolled Oats', quantity: 1, unitPrice: 120 },
    { taskType: 'manual_analysis', providedProduct: product, familyMember: null, familyMembers: [] },
    s0
  );
  assert.equal(s0.pendingActions[0].payload.familyMemberId, null);
  assert.equal(s0.pendingActions[0].payload.familyMemberName, null);
});

test('Corrupted or legacy localStorage values and nullish member lists do not crash', () => {
  const familyMembers = [
    { id: 'm1', name: 'Manu' },
    { id: 'm2', name: 'Anu' },
  ];
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  // Corrupted JSON
  store.set(`${MEMBER_SELECTION_STORAGE_PREFIX}fam-1`, '{broken json');
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), []);

  // Non-array JSON values (number, object)
  store.set(`${MEMBER_SELECTION_STORAGE_PREFIX}fam-1`, '12345');
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), []);
  store.set(`${MEMBER_SELECTION_STORAGE_PREFIX}fam-1`, '{"id":"m1"}');
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), []);

  // Mixed valid + invalid array entries
  store.set(`${MEMBER_SELECTION_STORAGE_PREFIX}fam-1`, JSON.stringify([123, null, 'deleted', 'm2']));
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), ['m2']);

  // Unquoted single-ID string stored in multi-member key migrates safely
  store.set(`${MEMBER_SELECTION_STORAGE_PREFIX}fam-1`, 'm1');
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, mockStorage), ['m1']);

  // Throwing storage does not crash
  const throwingStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {},
  };
  assert.deepEqual(loadPersistedMemberIds('fam-1', familyMembers, throwingStorage), []);

  // Undefined/null inputs do not crash helpers
  assert.deepEqual(toggleMemberSelection(undefined, 'm1'), ['m1']);
  assert.deepEqual(selectAllMembers(undefined), []);
  assert.equal(formatScreeningTriggerLabel(undefined, 0), 'None');
  assert.deepEqual(loadPersistedMemberIds('fam-1', undefined, mockStorage), []);
});

test('ErrorBoundary renders friendly fallback with Reload button on error', () => {
  const script = `
    import assert from 'node:assert/strict';
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { ErrorBoundary } from './src/components/ErrorBoundary.tsx';

    const derived = ErrorBoundary.getDerivedStateFromError(new Error('Hooks mismatch simulated'));
    assert.equal(derived.hasError, true);
    assert.equal(derived.errorMessage, 'Hooks mismatch simulated');

    const boundary = new ErrorBoundary({
      scope: 'app',
      children: React.createElement('div', null, 'Normal child'),
    });
    boundary.state = derived;
    const html = renderToStaticMarkup(boundary.render());
    assert.ok(html.includes('Something went wrong'));
    assert.ok(html.includes('Reload'));
    assert.ok(html.includes('Hooks mismatch simulated'));
  `;
  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });
});

test('Dashboard OverviewSection and HeaderMemberSelector render cleanly with empty member list', () => {
  const script = `
    import assert from 'node:assert/strict';
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { HeaderMemberSelector } from './src/components/HeaderMemberSelector.tsx';
    import { OverviewSection } from './src/components/OverviewSection.tsx';

    const selectorHtml = renderToStaticMarkup(
      React.createElement(HeaderMemberSelector, {
        members: [],
        selectedMemberIds: [],
        onChangeSelectedIds: () => {},
      })
    );
    assert.ok(selectorHtml.includes('None'));

    const overviewHtml = renderToStaticMarkup(
      React.createElement(OverviewSection, {
        familyName: 'Household',
        members: [],
        selectedMember: null,
        purchases: [],
        budgetSummary: null,
        latestReport: null,
        currency: 'INR',
        onNavigate: () => {},
      })
    );
    assert.ok(overviewHtml.includes('Household'));
  `;
  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });
});
