/**
 * Client-side fallback parser for raw Tesseract.js OCR text. Used by `OcrScannerSection.tsx`
 * when Gemini Vision label extraction is unavailable or times out, turning raw text into
 * editable ingredients, allergen tags, E-number additives, and per-100g nutrition fields.
 */
import type { ProductNutriments } from '../services/api.ts';

export interface ParsedOcrDraft {
  ingredientsText: string;
  allergensTags: string[];
  additivesTags: string[];
  nutriments: ProductNutriments;
}

/**
 * Runs a regex with one numeric capture group against OCR text, normalizes European
 * decimal commas to dots, and returns a non-negative number rounded to 2 decimal places.
 *
 * @param text - Cleaned OCR text block to search.
 * @param pattern - Regular expression whose first capture group matches the number.
 * @returns Parsed number, or `null` if no match or invalid.
 */
function extractNumberAfterPattern(text: string, pattern: RegExp): number | null {
  const match = text.match(pattern);
  if (!match || !match[1]) return null;
  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : null;
}

/**
 * Extracts structured label fields (ingredients list, allergens, E-number additives, and
 * per-100g nutrients) from unstructured OCR text for user review before analysis.
 * Converts sodium from mg to g (`/ 1000`) and derives salt/sodium via the 2.5x factor when only one is printed.
 *
 * @param rawText - Raw text recognized by Tesseract.js from a food label image.
 * @returns `ParsedOcrDraft` containing editable draft fields and `null` for unread nutrients.
 */
export function parseOcrLabelText(rawText: string): ParsedOcrDraft {
  const cleaned = rawText.replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').trim();

  // Extract Ingredients block if labeled
  let ingredientsText = '';
  // Match "Ingredients:" section until the next major nutrition/allergen/storage heading
  const ingMatch = cleaned.match(
    /ingredients?\s*[:\-]?\s*([\s\S]*?)(?=\n\s*(?:nutrition|nutritional|allergen|contains|may contain|storage|best before|manufactured|net weight|$))/i
  );
  if (ingMatch && ingMatch[1]) {
    ingredientsText = ingMatch[1].replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
  } else {
    // Fallback: if text looks like a comma-separated list, preserve cleaned text for user correction
    ingredientsText = cleaned.replace(/\n+/g, ' ').trim();
  }

  // Extract explicit "Contains:" allergens
  const allergensSet = new Set<string>();
  const containsMatch = cleaned.match(/(?:allergens?|contains)\s*[:\-]\s*([^\n.]+)/i);
  if (containsMatch && containsMatch[1]) {
    for (const part of containsMatch[1].split(/[,;]+/)) {
      const a = part.replace(/\band\b/gi, '').trim().toLowerCase();
      if (a.length >= 2 && a.length <= 40) allergensSet.add(a);
    }
  }

  // Scan common allergen keywords
  const commonAllergens = [
    'milk',
    'peanut',
    'peanuts',
    'almond',
    'hazelnut',
    'walnut',
    'cashew',
    'wheat',
    'gluten',
    'soy',
    'soya',
    'egg',
    'eggs',
    'fish',
    'shellfish',
    'sesame',
    'mustard',
  ];
  const lower = cleaned.toLowerCase();
  for (const kw of commonAllergens) {
    if (new RegExp(`\\b${kw}\\b`, 'i').test(lower)) {
      allergensSet.add(kw);
    }
  }

  // Extract E-number additives
  const additivesSet = new Set<string>();
  const eMatches = cleaned.match(/(?<!vitamin\s)\bE\s?\d{3}[a-z]?\b/gi) || [];
  for (const m of eMatches) {
    additivesSet.add(m.replace(/\s+/g, '').toUpperCase());
  }

  // Extract nutrition facts (handles optional kJ prefix before kcal, e.g. "2100 kJ / 500 kcal")
  // Extract nutritional values (prefer per 100g / explicit numeric labels)
  const energyKcal = extractNumberAfterPattern(
    cleaned,
    /(?:energy|calories?)\s*[:\-]?\s*(?:\d+\s*kJ\s*\/?\s*)?(\d+(?:[.,]\d+)?)\s*kcal/i
  ) ?? extractNumberAfterPattern(cleaned, /calories?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)/i);

  const fat = extractNumberAfterPattern(
    cleaned,
    /(?:total\s+)?fat\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i
  );

  const saturatedFat = extractNumberAfterPattern(
    cleaned,
    /(?:saturated\s+fat|saturates|of which saturates)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i
  );

  const carbohydrates = extractNumberAfterPattern(
    cleaned,
    /(?:total\s+)?carbohydrate?s?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i
  );

  const sugars = extractNumberAfterPattern(
    cleaned,
    /(?:of which\s+)?sugars?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i
  );

  const fiber = extractNumberAfterPattern(
    cleaned,
    /(?:dietary\s+)?fib(?:er|re)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i
  );

  const protein = extractNumberAfterPattern(
    cleaned,
    /proteins?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i
  );

  let sodium: number | null = null;
  const sodiumMg = extractNumberAfterPattern(cleaned, /sodium\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*mg/i);
  if (sodiumMg !== null) {
    // Convert milligrams (mg) to grams (g) to match ProductNutriments units
    sodium = Math.round((sodiumMg / 1000) * 1000) / 1000;
  } else {
    sodium = extractNumberAfterPattern(cleaned, /sodium\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i);
  }

  let salt = extractNumberAfterPattern(cleaned, /salt\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g/i);
  // Derive missing sodium or salt using standard 2.5x ratio (salt = sodium * 2.5)
  if (sodium === null && salt !== null) {
    sodium = Math.round((salt / 2.5) * 1000) / 1000;
  } else if (salt === null && sodium !== null) {
    salt = Math.round(sodium * 2.5 * 1000) / 1000;
  }

  return {
    ingredientsText,
    allergensTags: Array.from(allergensSet),
    additivesTags: Array.from(additivesSet),
    nutriments: {
      energyKcal,
      carbohydrates,
      sugars,
      protein,
      fat,
      saturatedFat,
      sodium,
      salt,
      fiber,
    },
  };
}
