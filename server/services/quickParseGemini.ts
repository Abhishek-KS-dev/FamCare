/**
 * Structured-output Gemini parser for multi-item Quick Text grocery lists (English,
 * Malayalam script, and Manglish), with automatic fallback to deterministic rule-based
 * splitting and built-in Malayalam food dictionary translation when Gemini is unconfigured,
 * times out, or returns invalid JSON.
 * Privacy rule: NEVER accepts or sends any family member, allergy, dietary, or health data
 * to Gemini — only the grocery list text itself is transmitted.
 */
import { Type } from '@google/genai';
import type { QuickParseItem, QuickParseResponse } from '../types.ts';
import {
  MALAYALAM_SCRIPT_REGEX,
  resolveMalayalamFoodName,
} from '../utils/malayalamFoodDict.ts';
import {
  MAX_QUICK_PARSE_ITEMS,
  inferQuickParseCategory,
  splitAndParseGroceryList,
  type SplitAndParseResult,
} from '../utils/quickParseSplitter.ts';
import { AGENT_MODEL, getGeminiClient, withTimeout } from './agent/client.ts';
import { matchQuickParseItems, type MatchQuickParseDependencies } from './quickParseMatcher.ts';

export const QUICK_PARSE_GEMINI_TIMEOUT_MS = 6000;

const ALLOWED_UNITS_SET = new Set(['kg', 'g', 'L', 'ml', 'pcs', 'bunch', 'bag']);

const ALLOWED_CATEGORIES_SET = new Set([
  'Vegetables',
  'Fruits',
  'Grains & Rice',
  'Meat & Poultry',
  'Fish & Seafood',
  'Dairy & Eggs',
  'Sugar & Sweeteners',
  'Legumes & Pulses',
  'Nuts & Seeds',
  'Herbs & Spices',
  'Other Unpackaged Food',
]);

const VAGUE_RULE_PHRASE_REGEX =
  /\b(handful|usual|regular|same|some|few|pinch|dash|bowl|cup|glass|spoon|tbsp|tsp|bit|little|kurachu|korachu|kurach|of|the)\b|(?:കുറച്ച്|സാധാരണ)/i;

export interface GeminiRawQuickParseItem {
  rawText: string;
  name: string;
  englishName: string;
  quantityValue: string;
  unit: string;
  category: string;
  isPackagedLikely: boolean;
  confidence: number;
}

export interface GeminiQuickParseClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: unknown;
      config?: unknown;
    }) => Promise<{ text?: string | null }>;
  };
}

export interface QuickParseGeminiDeps {
  aiClient?: GeminiQuickParseClient | null;
  timeoutMs?: number;
}

const QUICK_PARSE_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      rawText: { type: Type.STRING },
      name: { type: Type.STRING },
      englishName: { type: Type.STRING },
      quantityValue: { type: Type.STRING },
      unit: { type: Type.STRING },
      category: { type: Type.STRING },
      isPackagedLikely: { type: Type.BOOLEAN },
      confidence: { type: Type.NUMBER },
    },
    required: [
      'rawText',
      'name',
      'englishName',
      'quantityValue',
      'unit',
      'category',
      'isPackagedLikely',
      'confidence',
    ],
  },
};

const QUICK_PARSE_SYSTEM_INSTRUCTION =
  'You extract grocery items from spoken or typed shopping lists in English, Malayalam script, Manglish (Malayalam in Latin letters), or mixed Malayalam-English. ' +
  'Split the grocery list into distinct items and return JSON matching the schema. ' +
  'Keep rawText as the original wording from the input. Set name to the cleaned item name in the input language, AND set englishName to a standard English food name suitable for food database matching (for example: അരി -> "Rice", പാൽ -> "Milk", കപ്പ -> "Tapioca", മത്തി -> "Sardine", puttu -> "Puttu", basmati rice -> "Basmati Rice"). ' +
  'For vague quantities such as "a handful of almonds", estimate sensible standard weight/count (e.g., quantityValue "30", unit "g"). ' +
  'Allowed unit values ONLY: kg, g, L, ml, pcs, bunch, bag. ' +
  'Allowed category values ONLY: Vegetables, Fruits, Grains & Rice, Meat & Poultry, Fish & Seafood, Dairy & Eggs, Sugar & Sweeteners, Legumes & Pulses, Nuts & Seeds, Herbs & Spices, Other Unpackaged Food. ' +
  'Set isPackagedLikely to true for branded/packaged foods (noodles, biscuits, chips, packaged snacks, sauces, bottled drinks).';

/**
 * Normalizes any Gemini-returned unit alias into one of FamCare's 7 canonical units.
 *
 * @param unit - Raw unit string emitted by Gemini.
 * @returns One of `'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'bunch' | 'bag'`.
 */
function normalizeGeminiUnit(unit: string): string {
  const lower = unit.trim().toLowerCase();
  if (ALLOWED_UNITS_SET.has(unit.trim())) return unit.trim();
  if (['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'].includes(lower)) return 'kg';
  if (['g', 'gm', 'gms', 'gram', 'grams'].includes(lower)) return 'g';
  if (['l', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres'].includes(lower)) return 'L';
  if (['ml', 'mls', 'milliliter', 'millilitre', 'milliliters', 'millilitres'].includes(lower)) return 'ml';
  if (['bunch', 'bunches'].includes(lower)) return 'bunch';
  if (['bag', 'bags', 'sack'].includes(lower)) return 'bag';
  return 'pcs';
}

/**
 * Validates and normalizes a positive quantity string from Gemini output.
 *
 * @param qty - Raw `quantityValue` string from Gemini.
 * @param fallback - Deterministic quantity string to fall back to when invalid.
 * @returns Clean positive numeric string.
 */
function normalizeGeminiQuantity(qty: unknown, fallback: string): string {
  const num = Number(String(qty ?? '').trim());
  if (!Number.isFinite(num) || num <= 0 || num > 100000) {
    return fallback;
  }
  const rounded = Math.round(num * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Builds the strictly grocery-text-only Gemini request payload so zero family/user profile data
 * can ever enter the LLM call.
 *
 * @param rawText - Sanitized grocery list text entered or dictated by the user.
 * @returns Parameters object ready for `ai.models.generateContent(...)`.
 */
export function buildQuickParseGeminiRequest(rawText: string) {
  return {
    model: AGENT_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Extract and normalize every grocery item in this shopping list:\n"${rawText}"`,
          },
        ],
      },
    ],
    config: {
      systemInstruction: QUICK_PARSE_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: QUICK_PARSE_RESPONSE_SCHEMA,
      temperature: 0.1,
    },
  };
}

/**
 * Finds the best matching rule-parsed item corresponding to one Gemini-extracted item.
 *
 * @param geminiItem - Normalized Gemini candidate item.
 * @param geminiIndex - Position in Gemini output array.
 * @param ruleItems - Items produced by deterministic `splitAndParseGroceryList`.
 * @param usedRuleIndices - Rule indices already paired so no rule item is duplicated.
 * @returns Matching `QuickParseItem` and index, or `null` if unmatched.
 */
function findMatchingRuleItem(
  geminiItem: GeminiRawQuickParseItem,
  geminiIndex: number,
  ruleItems: QuickParseItem[],
  usedRuleIndices: Set<number>
): { item: QuickParseItem; index: number } | null {
  const gRaw = (geminiItem.rawText || '').trim().toLowerCase();
  const gName = (geminiItem.name || '').trim().toLowerCase();
  const gEnglish = (geminiItem.englishName || '').trim().toLowerCase();

  for (let i = 0; i < ruleItems.length; i++) {
    if (usedRuleIndices.has(i)) continue;
    const rRaw = ruleItems[i].rawText.trim().toLowerCase();
    const rName = ruleItems[i].parsed.name.trim().toLowerCase();
    const rEnglish = ruleItems[i].parsed.englishName.trim().toLowerCase();
    if (
      (gRaw && (rRaw === gRaw || rRaw.includes(gRaw) || gRaw.includes(rRaw))) ||
      (gName && (rName === gName || rRaw.includes(gName))) ||
      (gEnglish && (rEnglish === gEnglish || rName === gEnglish))
    ) {
      return { item: ruleItems[i], index: i };
    }
  }

  if (geminiIndex < ruleItems.length && !usedRuleIndices.has(geminiIndex) && ruleItems.length > 1) {
    const candidate = ruleItems[geminiIndex];
    const gTokens = `${gName} ${gEnglish}`
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    const rCorpus = `${candidate.rawText} ${candidate.parsed.name} ${candidate.parsed.englishName}`.toLowerCase();
    if (gTokens.some((t) => rCorpus.includes(t))) {
      return { item: candidate, index: geminiIndex };
    }
  }

  return null;
}

/**
 * Merges Gemini structured items with deterministic rule-based items:
 * preserves deterministic measurements (`12 pcs` for dozen, `0.5 kg` for അര കിലോ / arakkilo, explicit numbers/units)
 * while letting Gemini resolve vague phrases (`"a handful of almonds"`, `"the usual milk"`),
 * missing splits, and English `englishName` translations for Malayalam/Manglish food names.
 *
 * @param ruleResult - Baseline output from `splitAndParseGroceryList`.
 * @param geminiRawList - Parsed JSON items from Gemini structured output.
 * @returns Merged `{ items, truncated }` list ready for dataset matching.
 */
export function mergeRuleAndGeminiItems(
  ruleResult: SplitAndParseResult,
  geminiRawList: GeminiRawQuickParseItem[]
): { items: QuickParseItem[]; truncated: boolean } {
  let truncated = ruleResult.truncated;
  const boundedGemini = geminiRawList.slice(0, MAX_QUICK_PARSE_ITEMS);
  if (geminiRawList.length > MAX_QUICK_PARSE_ITEMS) {
    truncated = true;
  }

  const usedRuleIndices = new Set<number>();
  const merged: QuickParseItem[] = [];

  for (let i = 0; i < boundedGemini.length; i++) {
    const rawG = boundedGemini[i];
    const cleanName = typeof rawG.name === 'string' ? rawG.name.replace(/\s+/g, ' ').trim() : '';
    const rawEnglish =
      typeof rawG.englishName === 'string' ? rawG.englishName.replace(/\s+/g, ' ').trim() : '';
    if (!cleanName && !rawEnglish) continue;

    const matchedRule = findMatchingRuleItem(rawG, i, ruleResult.items, usedRuleIndices);
    if (matchedRule) {
      usedRuleIndices.add(matchedRule.index);
    }

    const r = matchedRule?.item;
    const ruleLooksVague =
      !r ||
      r.parsed.confidence < 0.85 ||
      VAGUE_RULE_PHRASE_REGEX.test(r.parsed.name) ||
      VAGUE_RULE_PHRASE_REGEX.test(r.rawText);

    const gConfidence =
      typeof rawG.confidence === 'number' && Number.isFinite(rawG.confidence)
        ? Math.max(0.1, Math.min(0.99, Math.round(rawG.confidence * 100) / 100))
        : 0.85;

    const fallbackDictEnglish = resolveMalayalamFoodName(cleanName || r?.parsed.name || '').englishName;
    const resolvedEnglishName =
      rawEnglish ||
      (r && !MALAYALAM_SCRIPT_REGEX.test(r.parsed.englishName) ? r.parsed.englishName : '') ||
      fallbackDictEnglish ||
      cleanName;

    const gCategory = ALLOWED_CATEGORIES_SET.has(rawG.category)
      ? rawG.category
      : inferQuickParseCategory(resolvedEnglishName);

    const resolvedName = ruleLooksVague ? cleanName || resolvedEnglishName : r.parsed.name;
    const resolvedQty = ruleLooksVague
      ? normalizeGeminiQuantity(rawG.quantityValue, r?.parsed.quantityValue || '1')
      : r.parsed.quantityValue;
    const resolvedUnit = ruleLooksVague ? normalizeGeminiUnit(rawG.unit || 'pcs') : r.parsed.unit;
    const resolvedCategory = ruleLooksVague ? gCategory : inferQuickParseCategory(resolvedEnglishName);
    const resolvedPackaged = Boolean(rawG.isPackagedLikely) || Boolean(r?.parsed.isPackagedLikely);

    merged.push({
      id: `qp-${merged.length + 1}`,
      rawText: r?.rawText || rawG.rawText?.trim() || resolvedName,
      parsed: {
        name: resolvedName,
        englishName: resolvedEnglishName,
        quantityValue: resolvedQty,
        unit: resolvedUnit,
        category: resolvedCategory,
        isPackagedLikely: resolvedPackaged,
        confidence: r && !ruleLooksVague ? Math.max(gConfidence, r.parsed.confidence) : gConfidence,
      },
      match: {
        source: 'none',
        product: null,
        confidence: 0,
      },
      alternatives: [],
      needsReview: true,
    });
  }

  // Keep any crisp rule-parsed items that Gemini accidentally omitted (within the 30-item cap).
  for (let i = 0; i < ruleResult.items.length; i++) {
    if (usedRuleIndices.has(i)) continue;
    const missedRule = ruleResult.items[i];
    if (missedRule.parsed.confidence < 0.85) continue;
    if (merged.length >= MAX_QUICK_PARSE_ITEMS) {
      truncated = true;
      break;
    }
    merged.push({
      ...missedRule,
      id: `qp-${merged.length + 1}`,
    });
  }

  return { items: merged, truncated };
}

/**
 * Uses Gemini structured JSON output to enhance/resolve multi-item grocery parsing when configured,
 * falling back cleanly to deterministic rule-based items (and built-in Malayalam dictionary) whenever
 * Gemini is unconfigured, fails, or times out.
 *
 * @param rawText - Sanitized multi-item grocery string (never includes any family/user health data).
 * @param ruleResult - Deterministic result from `splitAndParseGroceryList(rawText)`.
 * @param deps - Optional client/timeout overrides for unit tests.
 * @returns `{ items, truncated, orchestrationMode }`.
 */
export async function parseQuickListWithGeminiFallback(
  rawText: string,
  ruleResult: SplitAndParseResult,
  deps: QuickParseGeminiDeps = {}
): Promise<{
  items: QuickParseItem[];
  truncated: boolean;
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
}> {
  const ai = deps.aiClient !== undefined ? deps.aiClient : getGeminiClient();
  if (!ai) {
    return {
      items: ruleResult.items,
      truncated: ruleResult.truncated,
      orchestrationMode: 'deterministic_fallback',
    };
  }

  try {
    const requestPayload = buildQuickParseGeminiRequest(rawText);
    const timeoutMs = deps.timeoutMs ?? QUICK_PARSE_GEMINI_TIMEOUT_MS;
    const response = await withTimeout(
      ai.models.generateContent(requestPayload),
      timeoutMs,
      'Gemini Quick-Parse'
    );

    const text = (response.text || '').trim();
    if (!text) {
      throw new Error('Gemini returned empty JSON text for quick-parse.');
    }

    const cleanedJson = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsedJson = JSON.parse(cleanedJson);
    if (!Array.isArray(parsedJson) || parsedJson.length === 0) {
      throw new Error('Gemini quick-parse output was not a non-empty array.');
    }

    const merged = mergeRuleAndGeminiItems(ruleResult, parsedJson as GeminiRawQuickParseItem[]);
    if (merged.items.length === 0) {
      return {
        items: ruleResult.items,
        truncated: ruleResult.truncated,
        orchestrationMode: 'deterministic_fallback',
      };
    }

    return {
      items: merged.items,
      truncated: merged.truncated,
      orchestrationMode: 'gemini_agent',
    };
  } catch (err) {
    console.warn('[FamCare] Gemini quick-parse fallback to deterministic rules:', err);
    return {
      items: ruleResult.items,
      truncated: ruleResult.truncated,
      orchestrationMode: 'deterministic_fallback',
    };
  }
}

/**
 * Executes the complete Quick Parse backend pipeline:
 * (1) rule-based splitting, (2) Gemini structured enhancement with fallback, and
 * (3) concurrent IFCT + Open Food Facts dataset matching using `englishName`.
 *
 * @param sanitizedText - Validated, bounded grocery list text.
 * @param options - Optional test overrides for Gemini client and dataset matchers.
 * @returns Complete `QuickParseResponse` payload.
 */
export async function runQuickParsePipeline(
  sanitizedText: string,
  options: {
    geminiDeps?: QuickParseGeminiDeps;
    matchDeps?: MatchQuickParseDependencies;
    rawLengthTruncated?: boolean;
  } = {}
): Promise<QuickParseResponse> {
  const ruleResult = splitAndParseGroceryList(sanitizedText);
  const aiParseResult = await parseQuickListWithGeminiFallback(
    sanitizedText,
    ruleResult,
    options.geminiDeps
  );
  const matchedItems = await matchQuickParseItems(aiParseResult.items, options.matchDeps);

  return {
    items: matchedItems,
    rawText: ruleResult.rawText,
    truncated: Boolean(options.rawLengthTruncated) || aiParseResult.truncated,
    orchestrationMode: aiParseResult.orchestrationMode,
  };
}
