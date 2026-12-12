/**
 * Unit tests for the multi-item Quick Text grocery splitter (English, Malayalam script,
 * Manglish, and mixed lists), Malayalam food dictionary fallback, Gemini structured
 * `englishName` matching, privacy isolation, and voice commands.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_QUICK_PARSE_CHARS,
  MAX_QUICK_PARSE_ITEMS,
  splitAndParseGroceryList,
} from '../server/utils/quickParseSplitter.ts';
import { matchQuickParseItems } from '../server/services/quickParseMatcher.ts';
import {
  buildQuickParseGeminiRequest,
  parseQuickListWithGeminiFallback,
  runQuickParsePipeline,
} from '../server/services/quickParseGemini.ts';
import {
  findMatchingReviewItemIndex,
  parseVoiceCommand,
} from '../src/components/manual-entry/voiceCommands.ts';
import type { ProductData } from '../server/types.ts';

test('splitAndParseGroceryList parses English commas, "and", quantities, fractions, and packaged hints', () => {
  const input =
    '2 kg basmati rice, half a litre milk, a dozen eggs, one packet Maggi and 250 grams paneer';
  const result = splitAndParseGroceryList(input);

  assert.equal(result.truncated, false);
  assert.equal(result.items.length, 5);

  assert.deepEqual(
    {
      name: result.items[0].parsed.name,
      englishName: result.items[0].parsed.englishName,
      quantityValue: result.items[0].parsed.quantityValue,
      unit: result.items[0].parsed.unit,
      category: result.items[0].parsed.category,
    },
    {
      name: 'Basmati Rice',
      englishName: 'Basmati Rice',
      quantityValue: '2',
      unit: 'kg',
      category: 'Grains & Rice',
    }
  );

  assert.deepEqual(
    {
      name: result.items[1].parsed.name,
      quantityValue: result.items[1].parsed.quantityValue,
      unit: result.items[1].parsed.unit,
      category: result.items[1].parsed.category,
    },
    {
      name: 'Milk',
      quantityValue: '0.5',
      unit: 'L',
      category: 'Dairy & Eggs',
    }
  );

  assert.deepEqual(
    {
      name: result.items[2].parsed.name,
      quantityValue: result.items[2].parsed.quantityValue,
      unit: result.items[2].parsed.unit,
      category: result.items[2].parsed.category,
    },
    {
      name: 'Eggs',
      quantityValue: '12',
      unit: 'pcs',
      category: 'Dairy & Eggs',
    }
  );

  assert.equal(result.items[3].parsed.name, 'Maggi');
  assert.equal(result.items[3].parsed.quantityValue, '1');
  assert.equal(result.items[3].parsed.unit, 'pcs');
  assert.equal(result.items[3].parsed.isPackagedLikely, true);

  assert.equal(result.items[4].parsed.name, 'Paneer');
  assert.equal(result.items[4].parsed.quantityValue, '250');
  assert.equal(result.items[4].parsed.unit, 'g');
});

test('splitAndParseGroceryList handles fractions, "&", "plus", "then", newlines, and a couple of', () => {
  const input = `1/2 kg red lentils & 1 1/2 L curd plus a couple of apples\nthen half a dozen bananas`;
  const result = splitAndParseGroceryList(input);

  assert.equal(result.items.length, 4);

  assert.equal(result.items[0].parsed.name, 'Red Lentils');
  assert.equal(result.items[0].parsed.quantityValue, '0.5');
  assert.equal(result.items[0].parsed.unit, 'kg');

  assert.equal(result.items[1].parsed.name, 'Curd');
  assert.equal(result.items[1].parsed.quantityValue, '1.5');
  assert.equal(result.items[1].parsed.unit, 'L');

  assert.equal(result.items[2].parsed.name, 'Apples');
  assert.equal(result.items[2].parsed.quantityValue, '2');
  assert.equal(result.items[2].parsed.unit, 'pcs');

  assert.equal(result.items[3].parsed.name, 'Bananas');
  assert.equal(result.items[3].parsed.quantityValue, '6');
  assert.equal(result.items[3].parsed.unit, 'pcs');
});

test('splitAndParseGroceryList parses Malayalam script lists with connectors, numbers (അര, ഒന്നര), and units', () => {
  const input =
    'രണ്ട് കിലോ അരി പിന്നെ അര ലിറ്റർ പാൽ കൂടാതെ ഒന്നര കിലോ കപ്പ, 250 ഗ്രാം മത്തി, ഒരു ഡസൻ മുട്ട, 4 എണ്ണം പഴം';
  const result = splitAndParseGroceryList(input);

  assert.equal(result.items.length, 6);

  assert.equal(result.items[0].parsed.name, 'അരി');
  assert.equal(result.items[0].parsed.englishName, 'Rice');
  assert.equal(result.items[0].parsed.quantityValue, '2');
  assert.equal(result.items[0].parsed.unit, 'kg');

  assert.equal(result.items[1].parsed.name, 'പാൽ');
  assert.equal(result.items[1].parsed.englishName, 'Milk');
  assert.equal(result.items[1].parsed.quantityValue, '0.5');
  assert.equal(result.items[1].parsed.unit, 'L');

  assert.equal(result.items[2].parsed.name, 'കപ്പ');
  assert.equal(result.items[2].parsed.englishName, 'Tapioca');
  assert.equal(result.items[2].parsed.quantityValue, '1.5');
  assert.equal(result.items[2].parsed.unit, 'kg');

  assert.equal(result.items[3].parsed.name, 'മത്തി');
  assert.equal(result.items[3].parsed.englishName, 'Sardine');
  assert.equal(result.items[3].parsed.quantityValue, '250');
  assert.equal(result.items[3].parsed.unit, 'g');

  assert.equal(result.items[4].parsed.name, 'മുട്ട');
  assert.equal(result.items[4].parsed.englishName, 'Eggs');
  assert.equal(result.items[4].parsed.quantityValue, '12');
  assert.equal(result.items[4].parsed.unit, 'pcs');

  assert.equal(result.items[5].parsed.name, 'പഴം');
  assert.equal(result.items[5].parsed.englishName, 'Banana');
  assert.equal(result.items[5].parsed.quantityValue, '4');
  assert.equal(result.items[5].parsed.unit, 'pcs');
});

test('splitAndParseGroceryList parses Malayalam -ും coordinated lists and compound അരക്കിലോ', () => {
  const input = 'അരക്കിലോ തക്കാളിയും രണ്ട് ലിറ്റർ പാലും അഞ്ച് പാക്കറ്റ് ബിസ്കറ്റ്';
  // Note: test coordinated -ും suffix splitting with Malayalam dictionary items
  const coordInput = '2 കിലോ അരിയും അരക്കിലോ തക്കാളിയും പഴവും';
  const result = splitAndParseGroceryList(coordInput);

  assert.equal(result.items.length, 3);
  assert.equal(result.items[0].parsed.englishName, 'Rice');
  assert.equal(result.items[0].parsed.quantityValue, '2');
  assert.equal(result.items[0].parsed.unit, 'kg');

  assert.equal(result.items[1].parsed.englishName, 'Tomato');
  assert.equal(result.items[1].parsed.quantityValue, '0.5');
  assert.equal(result.items[1].parsed.unit, 'kg');

  assert.equal(result.items[2].parsed.englishName, 'Banana');
});

test('splitAndParseGroceryList parses Manglish lists accurately', () => {
  const input = 'randu kilo ari, arakkilo kappa, oru packet pal, moonnu ennam thenga';
  const result = splitAndParseGroceryList(input);

  assert.equal(result.items.length, 4);

  assert.equal(result.items[0].parsed.name, 'Ari');
  assert.equal(result.items[0].parsed.englishName, 'Rice');
  assert.equal(result.items[0].parsed.quantityValue, '2');
  assert.equal(result.items[0].parsed.unit, 'kg');
  assert.equal(result.items[0].rawText, 'randu kilo ari');

  assert.equal(result.items[1].parsed.name, 'Kappa');
  assert.equal(result.items[1].parsed.englishName, 'Tapioca');
  assert.equal(result.items[1].parsed.quantityValue, '0.5');
  assert.equal(result.items[1].parsed.unit, 'kg');

  assert.equal(result.items[2].parsed.name, 'Pal');
  assert.equal(result.items[2].parsed.englishName, 'Milk');
  assert.equal(result.items[2].parsed.quantityValue, '1');
  assert.equal(result.items[2].parsed.unit, 'pcs');
  assert.equal(result.items[2].parsed.isPackagedLikely, true);

  assert.equal(result.items[3].parsed.name, 'Thenga');
  assert.equal(result.items[3].parsed.englishName, 'Coconut');
  assert.equal(result.items[3].parsed.quantityValue, '3');
  assert.equal(result.items[3].parsed.unit, 'pcs');
});

test('splitAndParseGroceryList handles mixed Malayalam script, Manglish, and English in one sentence', () => {
  const input = '2 kg basmati rice പിന്നെ അര കിലോ കപ്പ and 1 packet Maggi കൂടാതെ ഒന്ന് കിലോ തക്കാളി';
  const result = splitAndParseGroceryList(input);

  assert.equal(result.items.length, 4);

  assert.equal(result.items[0].parsed.englishName, 'Basmati Rice');
  assert.equal(result.items[0].parsed.quantityValue, '2');
  assert.equal(result.items[0].parsed.unit, 'kg');

  assert.equal(result.items[1].parsed.englishName, 'Tapioca');
  assert.equal(result.items[1].parsed.quantityValue, '0.5');
  assert.equal(result.items[1].parsed.unit, 'kg');
  assert.equal(result.items[1].rawText, 'അര കിലോ കപ്പ');

  assert.equal(result.items[2].parsed.englishName, 'Maggi');
  assert.equal(result.items[2].parsed.isPackagedLikely, true);

  assert.equal(result.items[3].parsed.englishName, 'Tomato');
  assert.equal(result.items[3].parsed.quantityValue, '1');
  assert.equal(result.items[3].parsed.unit, 'kg');
});

test('splitAndParseGroceryList returns empty items on empty or whitespace input', () => {
  const empty = splitAndParseGroceryList('');
  assert.deepEqual(empty, { items: [], rawText: '', truncated: false });

  const blank = splitAndParseGroceryList('   \n  \t  ');
  assert.deepEqual(blank, { items: [], rawText: '', truncated: false });
});

test('splitAndParseGroceryList enforces max items and max char limits with truncated flag', () => {
  const manyItems = Array.from({ length: MAX_QUICK_PARSE_ITEMS + 10 }, (_, idx) => `1 kg item${idx + 1}`).join(', ');
  const itemCapped = splitAndParseGroceryList(manyItems);
  assert.equal(itemCapped.items.length, MAX_QUICK_PARSE_ITEMS);
  assert.equal(itemCapped.truncated, true);

  const oversizedText = '1 kg basmati rice, '.repeat(150);
  assert.ok(oversizedText.length > MAX_QUICK_PARSE_CHARS);
  const charCapped = splitAndParseGroceryList(oversizedText);
  assert.equal(charCapped.truncated, true);
  assert.ok(charCapped.rawText.length <= MAX_QUICK_PARSE_CHARS);
});

test('matchQuickParseItems matches using englishName and skips OFF for high-confidence IFCT hits', async () => {
  const { items } = splitAndParseGroceryList('2 കിലോ അരി, 1 ലിറ്റർ പാൽ');
  let offCalls = 0;
  const ifctQueriesSeen: string[] = [];

  const matched = await matchQuickParseItems(items, {
    searchIfctFn: (q, limit) => {
      ifctQueriesSeen.push(q);
      // Delegate to real IFCT search by importing default only if needed, or assert englishName query was passed
      assert.ok(!/[\u0D00-\u0D7F]/.test(q), `Expected English query instead of Malayalam script: ${q}`);
      return [];
    },
    searchOffFn: async (q) => {
      offCalls++;
      return { products: [], queryUsed: q };
    },
  });

  assert.deepEqual(ifctQueriesSeen, ['Rice', 'Milk']);

  // Also verify against real IFCT search with English + Malayalam inputs
  const { items: realItems } = splitAndParseGroceryList('1 kg basmati rice, 250 g paneer');
  const realMatched = await matchQuickParseItems(realItems, {
    searchOffFn: async (q) => {
      offCalls++;
      return { products: [], queryUsed: q };
    },
  });
  assert.equal(realMatched.length, 2);
  assert.equal(offCalls, 2); // Only the mocked empty IFCT run triggered OFF fallback
  for (const entry of realMatched) {
    assert.ok(entry.match.source === 'ifct_2017' || entry.match.source === 'prepared_dish_db');
    assert.ok(entry.match.product !== null);
    assert.ok(entry.match.confidence >= 0.7);
    assert.equal(entry.needsReview, false);
  }
});

test('matchQuickParseItems routes packaged items to Open Food Facts and caps alternatives at 3', async () => {
  const { items } = splitAndParseGroceryList('one packet Maggi');
  const offQueries: string[] = [];

  const makeMockOffProduct = (id: string, name: string, brand: string): ProductData => ({
    id,
    barcode: id,
    name,
    brand,
    category: 'Instant Noodles',
    categoriesTags: ['instant-noodles'],
    ingredientsText: 'Wheat flour, palm oil, salt, spices',
    allergensTags: ['wheat', 'gluten'],
    additivesTags: [],
    nutriScore: 'D',
    imageUrl: null,
    quantity: '70 g',
    nutriments: {
      energyKcal: 427,
      carbohydrates: 63.5,
      sugars: 2.1,
      protein: 8.2,
      fat: 15.7,
      saturatedFat: 7.4,
      sodium: 1.02,
      salt: 2.55,
      fiber: 3.1,
    },
    source: 'open_food_facts',
    missingFields: [],
  });

  const matched = await matchQuickParseItems(items, {
    searchOffFn: async (q) => {
      offQueries.push(q);
      return {
        queryUsed: q,
        products: [
          makeMockOffProduct('off-1', 'Maggi 2-Minute Noodles', 'Nestle'),
          makeMockOffProduct('off-2', 'Maggi Masala Cuppa', 'Nestle'),
          makeMockOffProduct('off-3', 'Maggi Atta Noodles', 'Nestle'),
          makeMockOffProduct('off-4', 'Maggi Oats Noodles', 'Nestle'),
          makeMockOffProduct('off-5', 'Maggi Nutri-licious', 'Nestle'),
        ],
      };
    },
  });

  assert.equal(offQueries.length, 1);
  assert.equal(matched[0].match.source, 'open_food_facts');
  assert.equal(matched[0].match.product?.name, 'Maggi 2-Minute Noodles');
  assert.equal(matched[0].needsReview, false);
  assert.equal(matched[0].alternatives.length, 3);
});

test('matchQuickParseItems marks gibberish items as source "none" and needsReview true without inventing data', async () => {
  const { items } = splitAndParseGroceryList('xzqwerty999');

  const matched = await matchQuickParseItems(items, {
    searchOffFn: async (q) => ({ products: [], queryUsed: q }),
  });

  assert.equal(matched.length, 1);
  assert.equal(matched[0].match.source, 'none');
  assert.equal(matched[0].match.product, null);
  assert.equal(matched[0].match.confidence, 0);
  assert.equal(matched[0].alternatives.length, 0);
  assert.equal(matched[0].needsReview, true);
});

test('runQuickParsePipeline dictionary fallback matches Malayalam staples with NO GEMINI_API_KEY', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const response = await runQuickParsePipeline('2 കിലോ അരി പിന്നെ അര ലിറ്റർ പാൽ, randu kilo thakkali', {
      matchDeps: {
        searchOffFn: async (q) => ({ products: [], queryUsed: q }),
      },
    });

    assert.equal(response.orchestrationMode, 'deterministic_fallback');
    assert.equal(response.items.length, 3);

    // Original raw wording preserved while englishName drives IFCT matching
    assert.equal(response.items[0].rawText, '2 കിലോ അരി');
    assert.equal(response.items[0].parsed.name, 'അരി');
    assert.equal(response.items[0].parsed.englishName, 'Rice');
    assert.ok(response.items[0].match.product !== null);

    assert.equal(response.items[1].rawText, 'അര ലിറ്റർ പാൽ');
    assert.equal(response.items[1].parsed.englishName, 'Milk');
    assert.equal(response.items[1].parsed.quantityValue, '0.5');
    assert.equal(response.items[1].parsed.unit, 'L');
    assert.ok(response.items[1].match.product !== null);

    assert.equal(response.items[2].rawText, 'randu kilo thakkali');
    assert.equal(response.items[2].parsed.englishName, 'Tomato');
    assert.equal(response.items[2].parsed.quantityValue, '2');
    assert.equal(response.items[2].parsed.unit, 'kg');
    assert.ok(response.items[2].match.product !== null);
  } finally {
    if (prevKey !== undefined) {
      process.env.GEMINI_API_KEY = prevKey;
    }
  }
});

test('parseQuickListWithGeminiFallback uses Gemini englishName for matching and preserves rawText + privacy', async () => {
  const input = 'a handful of almonds, 1 കിലോ ചക്ക, puttu';
  const ruleResult = splitAndParseGroceryList(input);
  let capturedPayload: unknown = null;

  const mockAi = {
    models: {
      generateContent: async (params: { model: string; contents: unknown; config?: unknown }) => {
        capturedPayload = params;
        return {
          text: JSON.stringify([
            {
              rawText: 'a handful of almonds',
              name: 'Almonds',
              englishName: 'Almonds',
              quantityValue: '30',
              unit: 'g',
              category: 'Nuts & Seeds',
              isPackagedLikely: false,
              confidence: 0.92,
            },
            {
              rawText: '1 കിലോ ചക്ക',
              name: 'ചക്ക',
              englishName: 'Jackfruit',
              quantityValue: '1',
              unit: 'kg',
              category: 'Fruits',
              isPackagedLikely: false,
              confidence: 0.91,
            },
            {
              rawText: 'puttu',
              name: 'Puttu',
              englishName: 'Puttu',
              quantityValue: '1',
              unit: 'pcs',
              category: 'Grains & Rice',
              isPackagedLikely: false,
              confidence: 0.62,
            },
          ]),
        };
      },
    },
  };

  const result = await parseQuickListWithGeminiFallback(input, ruleResult, {
    aiClient: mockAi,
  });

  assert.equal(result.orchestrationMode, 'gemini_agent');
  assert.equal(result.items.length, 3);
  assert.equal(result.items[0].parsed.englishName, 'Almonds');
  assert.equal(result.items[0].parsed.quantityValue, '30');
  assert.equal(result.items[1].rawText, '1 കിലോ ചക്ക');
  assert.equal(result.items[1].parsed.englishName, 'Jackfruit');
  assert.equal(result.items[2].parsed.name, 'Puttu');
  assert.equal(result.items[2].parsed.englishName, 'Puttu');

  // Verify low-confidence item is flagged for review during matching
  const matched = await matchQuickParseItems(result.items, {
    searchOffFn: async (q) => ({ products: [], queryUsed: q }),
  });
  assert.equal(matched[2].needsReview, true);

  // Privacy check: zero family health data in Gemini request payload
  const serialized = JSON.stringify(capturedPayload || buildQuickParseGeminiRequest(input)).toLowerCase();
  for (const forbidden of ['peanut', 'allergy', 'allergies', 'familymember', 'dietary', 'vegan', 'diabetes', 'avoid']) {
    assert.equal(serialized.includes(forbidden), false, `Found forbidden privacy token "${forbidden}" in Gemini payload`);
  }
});

test('parseQuickListWithGeminiFallback falls back to deterministic rules when Gemini fails or times out', async () => {
  const input = '1/2 kg paneer, a dozen eggs';
  const ruleResult = splitAndParseGroceryList(input);

  const failingAi = {
    models: {
      generateContent: async () => {
        throw new Error('Simulated 429 quota error');
      },
    },
  };

  const result = await parseQuickListWithGeminiFallback(input, ruleResult, {
    aiClient: failingAi,
  });

  assert.equal(result.orchestrationMode, 'deterministic_fallback');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].parsed.name, 'Paneer');
  assert.equal(result.items[1].parsed.quantityValue, '12');
  assert.equal(result.items[1].parsed.unit, 'pcs');
});

test('parseVoiceCommand parses English commands across languages and simple Malayalam commands', () => {
  assert.deepEqual(parseVoiceCommand('remove basmati rice'), {
    type: 'remove',
    target: 'basmati rice',
    raw: 'remove basmati rice',
  });
  assert.deepEqual(parseVoiceCommand('പാൽ കളയൂ'), {
    type: 'remove',
    target: 'പാൽ',
    raw: 'പാൽ കളയൂ',
  });
  assert.deepEqual(parseVoiceCommand('change basmati rice to 5 kg'), {
    type: 'change',
    target: 'basmati rice',
    quantityValue: '5',
    unit: 'kg',
    raw: 'change basmati rice to 5 kg',
  });
  assert.deepEqual(parseVoiceCommand('clear all'), { type: 'clear_all', raw: 'clear all' });
  assert.deepEqual(parseVoiceCommand('എല്ലാം കളയൂ'), { type: 'clear_all', raw: 'എല്ലാം കളയൂ' });
  assert.deepEqual(parseVoiceCommand('done'), { type: 'done', raw: 'done' });
  assert.deepEqual(parseVoiceCommand('തീർന്നു'), { type: 'done', raw: 'തീർന്നു' });
  assert.equal(parseVoiceCommand('2 കിലോ അരി'), null);

  const { items } = splitAndParseGroceryList('2 കിലോ അരി, 1 ലിറ്റർ പാൽ');
  assert.equal(findMatchingReviewItemIndex(items, 'rice'), 0);
  assert.equal(findMatchingReviewItemIndex(items, 'അരി'), 0);
  assert.equal(findMatchingReviewItemIndex(items, 'പാൽ'), 1);
  assert.equal(findMatchingReviewItemIndex(items, 'milk'), 1);
  assert.equal(findMatchingReviewItemIndex(items, 'cheese'), -1);
});
