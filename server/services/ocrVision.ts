/**
 * Shared Gemini Vision package-label OCR extraction service.
 * Validates JPEG/PNG/WebP base64 payloads, extracts visible label fields via Gemini Vision
 * with a 25s timeout, and normalizes structured `per100` nutrients and confidence metadata.
 * Called by `server/routes/ocr.routes.ts` and the `scan_label_image` tool in `toolExecutor.ts`.
 */
import type { ProductData, ProductNutriments } from '../types.ts';
import { computeMissingFields, reconcileSaltSodium } from '../utils/productPayload.ts';
import { getGeminiClient, withTimeout } from './agent/client.ts';

export interface OcrPer100Extraction {
  energyKcal: number | null;
  protein: number | null;
  carbohydrates: number | null;
  sugars: number | null;
  addedSugars: number | null;
  fat: number | null;
  saturatedFat: number | null;
  transFat: number | null;
  sodiumMg: number | null;
  fiber: number | null;
}

export interface OcrExtractionResult {
  productName: string | null;
  brand: string | null;
  ingredientsText: string | null;
  allergensText: string | null;
  additivesText: string | null;
  servingSize: string | null;
  servingsPerPack: string | null;
  per100: OcrPer100Extraction;
  unitBasis: '100 g' | '100 ml' | null;
  unreadableParts: string[];
  confidence: 'high' | 'medium' | 'low';
}

export type ExtractLabelResponse =
  | { ok: true; extraction: OcrExtractionResult }
  | { ok: false; statusCode: 400 | 500 | 503; error: string };

const ALLOWED_OCR_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const VISION_OCR_PROMPT =
  'You transcribe food packaging labels. Transcribe ONLY text that is actually visible. Never guess, infer, or complete missing text. If part of a word, number, or ingredient list is cut off, hidden, blurred or unreadable, write [unreadable] in its place. Do not add allergens or ingredients that are not printed. For nutrition, use the PER 100 g / PER 100 ml column, not the per-serving column. Return null for any value you cannot read. Return JSON only: {productName, brand, ingredientsText, allergensText, additivesText, servingSize, servingsPerPack, per100: {energyKcal, protein, carbohydrates, sugars, addedSugars, fat, saturatedFat, transFat, sodiumMg, fiber}, unitBasis (\'100 g\' | \'100 ml\' | null), unreadableParts: string[], confidence: \'high\' | \'medium\' | \'low\'}.';

/**
 * Validates and transcribes a food packaging photo using Gemini Vision.
 *
 * @param input - Base64-encoded image string and MIME type from the client.
 * @returns Normalized `OcrExtractionResult` or an HTTP-friendly failure status + error message.
 */
export async function extractLabelFromImage(input: {
  imageBase64?: unknown;
  mimeType?: unknown;
}): Promise<ExtractLabelResponse> {
  const rawMime = input.mimeType;
  if (typeof rawMime !== 'string' || !(ALLOWED_OCR_MIMES as readonly string[]).includes(rawMime)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Invalid mimeType. Must be image/jpeg, image/png, or image/webp.',
    };
  }
  const mimeType = rawMime as (typeof ALLOWED_OCR_MIMES)[number];

  const rawBase64 = input.imageBase64;
  if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Missing imageBase64 payload.',
    };
  }

  // Strip data URL prefix if sent and check decoded size <= ~1.5 MB.
  const base64Data = rawBase64.replace(/^data:[a-zA-Z0-9/+-]+;base64,/, '').trim();
  const approxDecodedBytes = (base64Data.length * 3) / 4;
  if (approxDecodedBytes > 1.6 * 1024 * 1024) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Image size exceeds the 1.5 MB limit. Please resize before uploading.',
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      statusCode: 503,
      error: 'Gemini API client is not configured on the server.',
    };
  }

  const visionModel =
    process.env.GEMINI_VISION_MODEL?.trim() ||
    process.env.GEMINI_AGENT_MODEL?.trim() ||
    'gemini-4-hydrogen';

  const response = await withTimeout(
    ai.models.generateContent({
      model: visionModel,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType,
              },
            },
            {
              text: VISION_OCR_PROMPT,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
      },
    }),
    25000,
    'Gemini Vision Extraction'
  );

  const rawText = (response.text || '').trim();
  if (!rawText) {
    return {
      ok: false,
      statusCode: 500,
      error: 'Gemini vision model returned an empty response.',
    };
  }

  const cleanedJsonText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleanedJsonText);
  } catch (err) {
    console.error('[FamCare] OCR JSON parse failed:', err);
    return {
      ok: false,
      statusCode: 500,
      error: 'Failed to parse JSON response from Gemini vision model.',
    };
  }

  const parseNum = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'string') {
      const cleaned = v.replace(/[^0-9.-]/g, '');
      const n = Number(cleaned);
      return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
    }
    const num = Number(v);
    return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
  };

  const parseStr = (v: unknown, maxLen = 3000): string | null => {
    if (typeof v !== 'string' || !v.trim()) return null;
    return v.trim().slice(0, maxLen);
  };

  const rawPer100 =
    parsed.per100 && typeof parsed.per100 === 'object'
      ? (parsed.per100 as Record<string, unknown>)
      : {};

  const per100: OcrPer100Extraction = {
    energyKcal: parseNum(rawPer100.energyKcal),
    protein: parseNum(rawPer100.protein),
    carbohydrates: parseNum(rawPer100.carbohydrates),
    sugars: parseNum(rawPer100.sugars),
    addedSugars: parseNum(rawPer100.addedSugars),
    fat: parseNum(rawPer100.fat),
    saturatedFat: parseNum(rawPer100.saturatedFat),
    transFat: parseNum(rawPer100.transFat),
    sodiumMg: parseNum(rawPer100.sodiumMg),
    fiber: parseNum(rawPer100.fiber),
  };

  const rawUnreadable = Array.isArray(parsed.unreadableParts)
    ? (parsed.unreadableParts.map((u) => parseStr(u, 200)).filter(Boolean) as string[])
    : [];

  const rawUnit = typeof parsed.unitBasis === 'string' ? parsed.unitBasis.trim().toLowerCase() : '';
  const unitBasis: '100 g' | '100 ml' | null = rawUnit.includes('ml')
    ? '100 ml'
    : rawUnit.includes('g')
      ? '100 g'
      : null;

  const rawConfidence =
    typeof parsed.confidence === 'string' ? parsed.confidence.trim().toLowerCase() : 'medium';
  const confidence: 'high' | 'medium' | 'low' =
    rawConfidence === 'high' || rawConfidence === 'low' ? rawConfidence : 'medium';

  return {
    ok: true,
    extraction: {
      productName: parseStr(parsed.productName, 200),
      brand: parseStr(parsed.brand, 150),
      ingredientsText: parseStr(parsed.ingredientsText, 4000),
      allergensText: parseStr(parsed.allergensText, 500),
      additivesText: parseStr(parsed.additivesText, 500),
      servingSize: parseStr(parsed.servingSize, 100),
      servingsPerPack: parseStr(parsed.servingsPerPack, 50),
      per100,
      unitBasis,
      unreadableParts: rawUnreadable,
      confidence,
    },
  };
}

/**
 * Converts a normalized `OcrExtractionResult` into a `ProductData` object suitable for
 * safety screening inside the Food Intelligence Agent (converting `sodiumMg` to grams/100g).
 *
 * @param extraction - Parsed Gemini Vision label data.
 * @returns Standardized `ProductData` marked `source: 'ocr_verified'` with `verifiedByUser: false`.
 */
export function buildProductFromOcrExtraction(extraction: OcrExtractionResult): ProductData {
  // Gemini Vision reports sodium in mg/100g; convert to g/100g to match deterministic rules.
  const sodiumGrams =
    extraction.per100.sodiumMg !== null
      ? Math.round((extraction.per100.sodiumMg / 1000) * 10000) / 10000
      : null;

  const nutriments: ProductNutriments = {
    energyKcal: extraction.per100.energyKcal,
    carbohydrates: extraction.per100.carbohydrates,
    sugars: extraction.per100.sugars,
    protein: extraction.per100.protein,
    fat: extraction.per100.fat,
    saturatedFat: extraction.per100.saturatedFat,
    sodium: sodiumGrams,
    salt: null,
    fiber: extraction.per100.fiber,
  };
  reconcileSaltSodium(nutriments);

  const allergensTags = extraction.allergensText
    ? extraction.allergensText
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [];
  const additivesTags = extraction.additivesText
    ? extraction.additivesText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    : [];

  const brand = extraction.brand || null;
  const ingredientsText = extraction.ingredientsText || null;
  const missingFields = computeMissingFields(
    nutriments,
    Boolean(ingredientsText),
    brand,
    'ocr_verified'
  );

  return {
    id: `ocr-${Date.now()}`,
    barcode: null,
    name: extraction.productName || 'OCR Scanned Product',
    brand,
    category: null,
    categoriesTags: [],
    ingredientsText,
    allergensTags,
    additivesTags,
    nutriScore: null,
    imageUrl: null,
    quantity: extraction.servingSize || null,
    nutriments,
    source: 'ocr_verified',
    verifiedByUser: false,
    missingFields,
    offUrl: null,
  };
}
