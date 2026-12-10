/**
 * Unit tests for the deterministic safety rules (the part of FamCare that decides allergy
 * conflicts WITHOUT the LLM). Run with:  npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeIngredientsAndAllergens,
  analyzeNutrition,
  checkFamilyCompatibilityDeterministic,
} from '../server/services/deterministicRules.ts';
import type { FamilyMemberRecord, ProductData } from '../server/types.ts';

const emptyNutriments = {
  energyKcal: null, carbohydrates: null, sugars: null, protein: null,
  fat: null, saturatedFat: null, sodium: null, salt: null, fiber: null,
};

function product(over: Partial<ProductData> = {}): ProductData {
  return {
    id: 'p1', barcode: null, name: 'Test Snack', brand: null, category: 'Snacks',
    categoriesTags: [], ingredientsText: null, allergensTags: [], additivesTags: [],
    nutriScore: null, imageUrl: null, quantity: null, nutriments: { ...emptyNutriments },
    source: 'manual_entry', missingFields: [], ...over,
  } as ProductData;
}

function member(over: Partial<FamilyMemberRecord> = {}): FamilyMemberRecord {
  return {
    id: 'm1', familyId: 'f1', userId: 'u1', name: 'Asha', age: 8,
    allergies: [], dietaryRestrictions: [], foodsToAvoid: [], nutritionalPreferences: [],
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
  };
}

test('peanut allergy + peanut ingredient => CONFLICT', () => {
  const r = checkFamilyCompatibilityDeterministic(
    product({ ingredientsText: 'Sugar, roasted peanuts, salt' }),
    member({ allergies: ['peanut'] })
  );
  assert.equal(r.status, 'CONFLICT');
  assert.equal(r.compatible, false);
  assert.ok(r.conflicts.length >= 1);
});

test('allergen is caught through the OFF allergen tag even if ingredient text is clean', () => {
  const r = checkFamilyCompatibilityDeterministic(
    product({ ingredientsText: 'Wheat flour, sugar', allergensTags: ['en:milk'] }),
    member({ allergies: ['milk'] })
  );
  assert.equal(r.status, 'CONFLICT');
});

test('missing ingredient data is never reported as safe', () => {
  const r = checkFamilyCompatibilityDeterministic(product({ ingredientsText: null }), member({ allergies: ['peanut'] }));
  assert.equal(r.status, 'CAUTION_INCOMPLETE_DATA');
  assert.notEqual(r.status, 'NO_KNOWN_CONFLICTS_FOUND');
});

test('no allergy overlap => NO_KNOWN_CONFLICTS_FOUND (wording is "no known", not "safe")', () => {
  const r = checkFamilyCompatibilityDeterministic(
    product({ ingredientsText: 'Rice flour, salt' }),
    member({ allergies: ['peanut'] })
  );
  assert.equal(r.status, 'NO_KNOWN_CONFLICTS_FOUND');
  assert.equal(r.conflicts.length, 0);
});

test('dietary restriction (vegan) conflicts with milk', () => {
  const r = checkFamilyCompatibilityDeterministic(
    product({ ingredientsText: 'Skimmed milk powder, cocoa' }),
    member({ dietaryRestrictions: ['vegan'] })
  );
  assert.equal(r.status, 'CONFLICT');
});

test('foodsToAvoid list is enforced', () => {
  const r = checkFamilyCompatibilityDeterministic(
    product({ ingredientsText: 'Tomato, onion, mushroom' }),
    member({ foodsToAvoid: ['mushroom'] })
  );
  assert.equal(r.status, 'CONFLICT');
});

test('result never leaks the member allergy list back (privacy: only counts)', () => {
  const r = checkFamilyCompatibilityDeterministic(product({ ingredientsText: 'Rice' }), member({ allergies: ['peanut', 'egg'] }));
  assert.equal(r.checkedAgainst.allergiesCount, 2);
});

test('E-number additive is detected', () => {
  const r = analyzeIngredientsAndAllergens(product({ ingredientsText: 'Water, emulsifier E471, sugar' }));
  assert.ok(r.detectedAdditives.some((a) => /e\s?471/i.test(a)));
});

test('"Vitamin E 400" is NOT misread as additive E400 (DATA-05 regression)', () => {
  const r = analyzeIngredientsAndAllergens(product({ ingredientsText: 'Water, Vitamin E 400, sugar' }));
  assert.equal(r.detectedAdditives.length, 0);
});

test('missing nutrition stays "unavailable" instead of being invented', () => {
  const r = analyzeNutrition(product());
  assert.equal(r.hasAnyNutritionData, false);
  assert.ok(r.observations.every((o) => o.level === 'unavailable' || o.value === null));
});

test('very high sugar is flagged as a concern', () => {
  const r = analyzeNutrition(product({ nutriments: { ...emptyNutriments, sugars: 45, energyKcal: 400 } }));
  assert.ok(r.concerns.length > 0);
  assert.ok(r.observations.some((o) => /sugar/i.test(o.nutrient) && o.level === 'high'));
});
