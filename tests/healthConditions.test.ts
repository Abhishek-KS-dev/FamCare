/**
 * Unit tests for `server/data/healthConditions.json`, `server/services/conditions.ts`,
 * checker compatibility auditing, and new `deterministicRules.ts` condition rules.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  findUnknownHealthConditionIds,
  getAllHealthConditions,
  isConditionValueAutoChecked,
  searchHealthConditions,
} from '../server/services/conditions.ts';
import {
  checkFamilyCompatibilityDeterministic,
  isRuleSupportedByChecker,
} from '../server/services/deterministicRules.ts';
import { parseAndValidateMemberBody } from '../server/routes/familyMembers.routes.ts';
import { db } from '../server/db/store.ts';
import { sanitizeAutoAddedRecord, sanitizeConditionIds } from '../server/utils/sanitize.ts';
import {
  applyConditionToMemberForm,
  filterConditionsByQuery,
  getInitialManualSectionOpen,
  getManualEntriesSummary,
  removeConditionFromMemberForm,
  shouldAutoExpandManualOnError,
  syncAutoAddedAfterManualEdit,
} from '../src/components/family-profiles/conditionHelpers.ts';
import { EMPTY_MEMBER_FORM } from '../src/components/family-profiles/constants.ts';
import type { FamilyMemberRecord, ProductData } from '../server/types.ts';

const baseProduct: ProductData = {
  id: 'test-cond-1',
  barcode: null,
  name: 'Test Food',
  brand: null,
  category: 'Snacks',
  categoriesTags: [],
  ingredientsText: 'oats, water',
  allergensTags: [],
  additivesTags: [],
  nutriScore: null,
  imageUrl: null,
  quantity: '100 g',
  nutriments: {
    energyKcal: 180,
    carbohydrates: 20,
    sugars: 3,
    protein: 6,
    fat: 5,
    saturatedFat: 1.5,
    sodium: 0.2,
    salt: 0.5,
    fiber: 5,
  },
  source: 'manual_entry',
  missingFields: [],
};

const baseMember: FamilyMemberRecord = {
  id: 'm-1',
  familyId: 'fam-1',
  userId: 'u-1',
  name: 'Meera',
  age: 40,
  allergies: [],
  dietaryRestrictions: [],
  foodsToAvoid: [],
  nutritionalPreferences: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

test('healthConditions.json contains >= 25 conditions, required topics, sources, and never defines allergies', () => {
  const conditions = getAllHealthConditions();
  assert.ok(conditions.length >= 25, `Expected at least 25 conditions, found ${conditions.length}`);

  const requiredIds = [
    'high_cholesterol',
    'type_2_diabetes',
    'prediabetes',
    'hypertension',
    'chronic_kidney_disease',
    'hypothyroidism',
    'pcos',
    'gout',
    'celiac_disease',
    'lactose_intolerance',
    'anaemia',
    'fatty_liver',
    'heart_disease',
    'obesity',
    'pregnancy',
    'lactation',
    'elderly',
    'child',
    'gerd_acidity',
    'ibs',
  ];

  const ids = new Set(conditions.map((c) => c.id));
  for (const reqId of requiredIds) {
    assert.ok(ids.has(reqId), `Missing required condition id "${reqId}"`);
  }

  for (const cond of conditions) {
    assert.ok(cond.name.trim().length > 0);
    assert.ok(cond.aliases.length >= 2);
    assert.ok(cond.sources.length >= 1, `Condition ${cond.id} is missing sources`);
    assert.equal('allergies' in cond, false, `Condition ${cond.id} must never specify allergies`);
  }

  assert.deepEqual(findUnknownHealthConditionIds(['type_2_diabetes', 'made_up_condition']), ['made_up_condition']);
});

test('CHECKER AUDIT: every value in healthConditions.json is supported by deterministicRules OR marked checked: false', () => {
  const conditions = getAllHealthConditions();

  for (const cond of conditions) {
    for (const restriction of cond.dietaryRestrictions) {
      const supported = isRuleSupportedByChecker('dietaryRestrictions', restriction);
      const explicitlyUnchecked = !isConditionValueAutoChecked(cond, restriction);
      assert.ok(
        supported || explicitlyUnchecked,
        `Condition "${cond.id}" dietaryRestriction "${restriction}" is neither supported by deterministicRules nor marked checked: false`
      );
      if (supported) {
        assert.equal(
          explicitlyUnchecked,
          false,
          `Condition "${cond.id}" restriction "${restriction}" IS supported by checker and should not be marked checked: false`
        );
      }
    }

    for (const pref of cond.nutritionalPreferences) {
      const supported = isRuleSupportedByChecker('nutritionalPreferences', pref);
      const explicitlyUnchecked = !isConditionValueAutoChecked(cond, pref);
      assert.ok(
        supported || explicitlyUnchecked,
        `Condition "${cond.id}" nutritionalPreference "${pref}" is neither supported by deterministicRules nor marked checked: false`
      );
      if (supported) {
        assert.equal(
          explicitlyUnchecked,
          false,
          `Condition "${cond.id}" preference "${pref}" IS supported by checker and should not be marked checked: false`
        );
      }
    }
  }
});

test('searchHealthConditions finds conditions by English, Malayalam script, and Manglish aliases', () => {
  assert.equal(searchHealthConditions('പ്രമേഹം')[0]?.id, 'type_2_diabetes');
  assert.equal(searchHealthConditions('madhumeham')[0]?.id, 'type_2_diabetes');
  assert.equal(searchHealthConditions('രക്തസമ്മർദ്ദം')[0]?.id, 'hypertension');
  assert.equal(searchHealthConditions('vrikka rogam')[0]?.id, 'chronic_kidney_disease');
  assert.equal(searchHealthConditions('തൈറോയ്ഡ്')[0]?.id, 'hypothyroidism');
  assert.equal(searchHealthConditions('സന്ധിവാതം')[0]?.id, 'gout');
  assert.equal(searchHealthConditions('വിളർച്ച')[0]?.id, 'anaemia');
  assert.equal(searchHealthConditions('acid reflux')[0]?.id, 'gerd_acidity');
});

test('deterministicRules enforces newly added condition rules (Low-Saturated-Fat, Low-Carb, Low-Protein, Low-Purine, Caffeine-Free, Alcohol-Free)', () => {
  const highSatFat = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, nutriments: { ...baseProduct.nutriments, saturatedFat: 8 } },
    { ...baseMember, nutritionalPreferences: ['Low-Saturated-Fat'] }
  );
  assert.equal(highSatFat.status, 'CONFLICT');
  assert.equal(highSatFat.conflicts[0]?.ruleTriggered, 'Low-Saturated-Fat');

  const highCarb = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, nutriments: { ...baseProduct.nutriments, carbohydrates: 45 } },
    { ...baseMember, nutritionalPreferences: ['Low-Carb'] }
  );
  assert.equal(highCarb.status, 'CONFLICT');
  assert.equal(highCarb.conflicts[0]?.ruleTriggered, 'Low-Carb');

  const highProtein = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, nutriments: { ...baseProduct.nutriments, protein: 22 } },
    { ...baseMember, nutritionalPreferences: ['Low-Protein'] }
  );
  assert.equal(highProtein.status, 'CONFLICT');
  assert.equal(highProtein.conflicts[0]?.ruleTriggered, 'Low-Protein');

  const purineProduct = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, ingredientsText: 'sardines, vegetable oil, salt' },
    { ...baseMember, dietaryRestrictions: ['Low-Purine'] }
  );
  assert.equal(purineProduct.status, 'CONFLICT');
  assert.equal(purineProduct.conflicts[0]?.ruleTriggered, 'Low-Purine');

  const caffeineProduct = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, ingredientsText: 'water, sugar, caffeine, caramel color' },
    { ...baseMember, dietaryRestrictions: ['Caffeine-Free'] }
  );
  assert.equal(caffeineProduct.status, 'CONFLICT');

  const alcoholProduct = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, ingredientsText: 'fermented barley, hops, alcohol, water' },
    { ...baseMember, dietaryRestrictions: ['Alcohol-Free'] }
  );
  assert.equal(alcoholProduct.status, 'CONFLICT');

  // Unchecked terms (checked: false) must not trigger false ingredient substring conflicts.
  const uncheckedPass = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, ingredientsText: 'fortified iron oats, potassium rich banana' },
    { ...baseMember, dietaryRestrictions: ['Low-Potassium', 'High-Iron'] }
  );
  assert.equal(uncheckedPass.status, 'NO_KNOWN_CONFLICTS_FOUND');
});

test('unknown health condition IDs are rejected by familyMembers route validation', () => {
  const rejected = parseAndValidateMemberBody({
    name: 'Asha',
    conditions: ['type_2_diabetes', 'unknown_condition_xyz'],
  });
  assert.equal(rejected.ok, false);
  if (rejected.ok === false) {
    assert.equal(rejected.statusCode, 400);
    assert.ok(rejected.error.includes('unknown_condition_xyz'));
  }

  const badType = parseAndValidateMemberBody({
    name: 'Asha',
    conditions: 'type_2_diabetes',
  });
  assert.equal(badType.ok, false);

  const accepted = parseAndValidateMemberBody({
    name: 'Asha',
    conditions: ['type_2_diabetes', 'hypertension'],
    autoAdded: {
      'Low-Sodium': ['hypertension'],
      'Low-Sugar': ['type_2_diabetes'],
      'Bad-Key': ['nonexistent_condition'],
    },
    notes: 'Confirmed with dietitian.   '.repeat(30),
  });
  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.deepEqual(accepted.data.conditions, ['type_2_diabetes', 'hypertension']);
    assert.deepEqual(accepted.data.autoAdded, {
      'Low-Sodium': ['hypertension'],
      'Low-Sugar': ['type_2_diabetes'],
    });
    assert.ok(accepted.data.notes.length <= 300);
  }
});

test('sanitizeConditionIds and sanitizeAutoAddedRecord filter safely', () => {
  const validSet = new Set(['hypertension', 'gout']);
  const sanitized = sanitizeConditionIds(['hypertension', 'hypertension', 'bogus'], validSet);
  assert.deepEqual(sanitized.valid, ['hypertension']);
  assert.deepEqual(sanitized.unknown, ['bogus']);

  const safeMap = sanitizeAutoAddedRecord(
    { 'Low-Sodium': ['hypertension', 'bogus'], 'Low-Purine': ['gout'] },
    validSet
  );
  assert.deepEqual(safeMap, {
    'Low-Sodium': ['hypertension'],
    'Low-Purine': ['gout'],
  });
});

test('notes field on member profile is ignored by compatibility checker and old records load safely via store', async () => {
  // Ensure notes text never causes false allergy/food conflicts
  const result = checkFamilyCompatibilityDeterministic(
    { ...baseProduct, ingredientsText: 'wheat flour, peanut oil' },
    { ...baseMember, notes: 'peanut allergy history? monitor sugar' }
  );
  assert.equal(result.status, 'NO_KNOWN_CONFLICTS_FOUND');

  // Verify local fallback store loads true legacy records missing conditions/autoAdded/notes and restores disk cleanly
  const dbPath = path.resolve(process.cwd(), '.nutritrack-local-db.json');
  const hadFile = fs.existsSync(dbPath);
  const originalDbRaw = hadFile ? fs.readFileSync(dbPath, 'utf-8') : null;

  try {
    const owner = await db.users.create({
      name: 'Test Owner',
      email: `cond-test-${Date.now()}@example.com`,
      passwordHash: 'hash',
      currency: 'INR',
    });
    const fam = await db.families.create(owner.id, 'Test Family');

    // Write a legacy familyMember directly into local JSON without new fields
    const currentDb = JSON.parse(fs.readFileSync(dbPath, 'utf-8')) as {
      familyMembers: Array<Record<string, unknown>>;
    };
    const legacyId = '64f000000000000000000099';
    currentDb.familyMembers.push({
      id: legacyId,
      familyId: fam.id,
      userId: owner.id,
      name: 'Legacy Member',
      age: 55,
      allergies: ['Peanut'],
      dietaryRestrictions: ['Vegetarian'],
      foodsToAvoid: [],
      nutritionalPreferences: ['Low-Sodium'],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    });
    fs.writeFileSync(dbPath, JSON.stringify(currentDb, null, 2), 'utf-8');

    const listed = await db.familyMembers.listByUser(owner.id, fam.id);
    assert.equal(listed.length, 1);
    assert.deepEqual(listed[0].conditions, []);
    assert.deepEqual(listed[0].autoAdded, {});
    assert.equal(listed[0].notes, '');

    const found = await db.familyMembers.findOwnedById(legacyId, owner.id);
    assert.ok(found);
    assert.deepEqual(found.conditions, []);
    assert.deepEqual(found.autoAdded, {});
    assert.equal(found.notes, '');

    const updated = await db.familyMembers.updateOwned(legacyId, owner.id, {
      conditions: ['hypertension'],
      autoAdded: { 'Low-Sodium': ['hypertension'] },
      notes: 'Check BP weekly',
    });
    assert.ok(updated);
    assert.deepEqual(updated.conditions, ['hypertension']);
    assert.deepEqual(updated.autoAdded, { 'Low-Sodium': ['hypertension'] });
    assert.equal(updated.notes, 'Check BP weekly');
  } finally {
    if (originalDbRaw !== null) {
      fs.writeFileSync(dbPath, originalDbRaw, 'utf-8');
    } else if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
  }
});

test('UI conditionHelpers: applying merges without duplicates, tracks autoAdded, and never modifies allergies', () => {
  const catalog = getAllHealthConditions();
  const diabetes = catalog.find((c) => c.id === 'type_2_diabetes')!;
  const hypertension = catalog.find((c) => c.id === 'hypertension')!;
  assert.ok(diabetes && hypertension);

  // User already entered Peanut allergy and manual "Low-Sodium" before selecting any condition.
  let form = {
    ...EMPTY_MEMBER_FORM,
    name: 'Ravi',
    allergies: 'Peanut',
    nutritionalPreferences: 'low-sodium',
  };

  form = applyConditionToMemberForm(form, diabetes, {
    dietaryRestrictions: diabetes.dietaryRestrictions,
    foodsToAvoid: ['refined sugar', 'maida'],
    nutritionalPreferences: ['Low-Sugar', 'High-Fiber'],
  });

  // Allergies untouched
  assert.equal(form.allergies, 'Peanut');
  assert.deepEqual(form.conditions, ['type_2_diabetes']);
  assert.deepEqual(form.autoAdded['Low-Sugar'], ['type_2_diabetes']);
  assert.deepEqual(form.autoAdded['High-Fiber'], ['type_2_diabetes']);

  // Applying hypertension should NOT duplicate existing manual "low-sodium" and MUST NOT claim ownership of it,
  // while shared "High-Fiber" IS already auto-added so hypertension joins High-Fiber's owners.
  form = applyConditionToMemberForm(form, hypertension, {
    dietaryRestrictions: [],
    foodsToAvoid: ['pickles'],
    nutritionalPreferences: ['Low-Sodium', 'Low-Saturated-Fat', 'High-Fiber'],
  });

  assert.equal(form.allergies, 'Peanut');
  assert.deepEqual(form.conditions, ['type_2_diabetes', 'hypertension']);
  const prefsLower = form.nutritionalPreferences.split(',').map((s) => s.trim().toLowerCase());
  assert.equal(prefsLower.filter((x) => x === 'low-sodium').length, 1);
  assert.equal(prefsLower.filter((x) => x === 'high-fiber').length, 1);
  assert.equal(form.autoAdded['Low-Sodium'], undefined);
  assert.deepEqual(form.autoAdded['High-Fiber'], ['type_2_diabetes', 'hypertension']);
  assert.deepEqual(form.autoAdded['Low-Saturated-Fat'], ['hypertension']);

  // Removing hypertension removes Low-Saturated-Fat and pickles, keeps shared High-Fiber AND manual low-sodium!
  const afterRemoveHypertension = removeConditionFromMemberForm(form, 'hypertension');
  assert.equal(afterRemoveHypertension.allergies, 'Peanut');
  assert.deepEqual(afterRemoveHypertension.conditions, ['type_2_diabetes']);
  assert.ok(afterRemoveHypertension.nutritionalPreferences.toLowerCase().includes('low-sodium'));
  assert.ok(afterRemoveHypertension.nutritionalPreferences.toLowerCase().includes('high-fiber'));
  assert.equal(afterRemoveHypertension.nutritionalPreferences.includes('Low-Saturated-Fat'), false);
  assert.equal(afterRemoveHypertension.foodsToAvoid.includes('pickles'), false);
  assert.ok(afterRemoveHypertension.foodsToAvoid.includes('refined sugar'));
  assert.deepEqual(afterRemoveHypertension.autoAdded['High-Fiber'], ['type_2_diabetes']);

  // Removing the last condition removes remaining auto-added items while keeping manual "low-sodium".
  const afterRemoveDiabetes = removeConditionFromMemberForm(afterRemoveHypertension, 'type_2_diabetes');
  assert.deepEqual(afterRemoveDiabetes.conditions, []);
  assert.equal(afterRemoveDiabetes.foodsToAvoid, '');
  assert.equal(afterRemoveDiabetes.nutritionalPreferences, 'low-sodium');
  assert.deepEqual(afterRemoveDiabetes.autoAdded, {});
});

test('UI conditionHelpers: alias filter supports Malayalam/Manglish and manual deletion prunes autoAdded', () => {
  const catalog = getAllHealthConditions();
  assert.equal(filterConditionsByQuery(catalog, 'പ്രമേഹം')[0]?.id, 'type_2_diabetes');
  assert.equal(filterConditionsByQuery(catalog, 'vrikka rogam')[0]?.id, 'chronic_kidney_disease');

  const gerd = catalog.find((c) => c.id === 'gerd_acidity')!;
  const applied = applyConditionToMemberForm(EMPTY_MEMBER_FORM, gerd, {
    dietaryRestrictions: ['Caffeine-Free'],
    foodsToAvoid: [],
    nutritionalPreferences: ['Low-Fat'],
  });
  assert.ok(applied.autoAdded['Caffeine-Free']);

  const afterManualDelete = syncAutoAddedAfterManualEdit({
    ...applied,
    dietaryRestrictions: '',
  });
  assert.equal(afterManualDelete.autoAdded['Caffeine-Free'], undefined);
  assert.deepEqual(afterManualDelete.autoAdded['Low-Fat'], ['gerd_acidity']);
});

test('Manual entries toggle helpers: default collapsed for new member, auto-open on edit with data, summary count, allergy status, and error auto-expand', () => {
  // 1. Collapsed by default for a new member
  assert.equal(getInitialManualSectionOpen(null, EMPTY_MEMBER_FORM), false);

  // 2. Collapsed when editing a member with no manual entries
  assert.equal(getInitialManualSectionOpen('member-1', EMPTY_MEMBER_FORM), false);

  // 3. Auto-open when editing a member who has any allergy, restriction, avoid, or preference
  assert.equal(
    getInitialManualSectionOpen('member-1', { ...EMPTY_MEMBER_FORM, allergies: 'Peanut' }),
    true
  );
  assert.equal(
    getInitialManualSectionOpen('member-1', { ...EMPTY_MEMBER_FORM, nutritionalPreferences: 'Low-Sodium' }),
    true
  );

  // 4. Summary chips & count badge after applying a condition (keeps new member section collapsed unless user opens)
  const catalog = getAllHealthConditions();
  const hypertension = catalog.find((c) => c.id === 'hypertension')!;
  const afterApply = applyConditionToMemberForm(EMPTY_MEMBER_FORM, hypertension, {
    dietaryRestrictions: [],
    foodsToAvoid: ['pickles'],
    nutritionalPreferences: ['Low-Sodium', 'Low-Saturated-Fat'],
  });
  assert.equal(getInitialManualSectionOpen(null, afterApply), false);

  const summary = getManualEntriesSummary(afterApply);
  assert.equal(summary.totalCount, 3);
  assert.deepEqual(summary.allergies, []); // Allergy status: "No allergies added"
  assert.deepEqual(summary.foodsToAvoid, ['pickles']);
  assert.deepEqual(summary.nutritionalPreferences, ['Low-Sodium', 'Low-Saturated-Fat']);

  // 5. Auto-expand on validation/API errors targeting manual fields
  assert.equal(shouldAutoExpandManualOnError('Allergies list is invalid.'), true);
  assert.equal(shouldAutoExpandManualOnError('Dietary restriction format error'), true);
  assert.equal(shouldAutoExpandManualOnError('Member name is required.'), false);
});
