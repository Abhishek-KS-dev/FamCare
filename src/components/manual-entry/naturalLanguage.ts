/**
 * Client-side natural-language parsing (`parseNaturalLanguageInput`) and category inference
 * helpers for Quick Text mode and food auto-categorization.
 * Called by `ManualEntrySection.tsx` and exported for client/tests; depends on `./constants.ts`.
 */
import type { UnitType, UnpackagedCategory } from './constants.ts';

/**
 * Capitalizes the first letter of every word in a food name string.
 *
 * @param str - Raw food name string.
 * @returns Title-cased string.
 */
export function capitalizeWords(str: string): string {
  return str.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Parses a natural-language grocery entry (such as `"2 kg basmati rice"` or `"a bunch of spinach"`)
 * into a food name, numeric quantity, and allowed unit using client-side regexes.
 * Ambiguous portions like `"a handful of almonds"` return `success: false` so the backend AI can interpret them.
 *
 * @param text - Raw user text typed into Quick Text mode.
 * @returns Object with `success` boolean, capitalized `name`, `quantityValue`, and normalized `unit`.
 */
export function parseNaturalLanguageInput(text: string): {
  success: boolean;
  name: string;
  quantityValue: string;
  unit: UnitType;
} {
  const trimmed = text.trim();
  if (!trimmed) {
    return { success: false, name: '', quantityValue: '', unit: 'kg' };
  }

  // Regex pattern: optional leading number (e.g. 2, 2.5, 1/2), optional unit, remainder is name
  // Match e.g. "2 kg basmati rice", "500g spinach", "1 bunch fresh mint", "3 pcs apple"
  const regex = /^(\d+(?:\.\d+)?|\d+\/\d+)?\s*(kg|kilo|kilogram|kilograms|g|gram|grams|l|liter|liters|litre|litres|ml|milliliter|milliliters|pcs|pc|piece|pieces|bunch|bunches|bag|bags)?\s*(?:of\s+)?(.+)$/i;
  const match = trimmed.match(regex);

  if (match) {
    const rawNum = match[1] || '';
    const rawUnit = match[2] ? match[2].toLowerCase() : '';
    let namePart = match[3] ? match[3].trim() : '';

    // Handle portion phrases like "a bunch of", "a bag of", "a handful of"
    if (!rawNum && /^(a|an|one)\s+(bunch|bag|handful|bowl|piece|kg|gram)\s+(?:of\s+)?/i.test(trimmed)) {
      const portionMatch = trimmed.match(/^(?:a|an|one)\s+(bunch|bag|handful|bowl|piece|kg|gram)\s+(?:of\s+)?(.+)$/i);
      if (portionMatch) {
        const pUnit = portionMatch[1].toLowerCase();
        namePart = portionMatch[2].trim();
        if (pUnit === 'bunch' || pUnit === 'bunches') {
          return { success: true, name: capitalizeWords(namePart), quantityValue: '1', unit: 'bunch' };
        }
        if (pUnit === 'bag' || pUnit === 'bags') {
          return { success: true, name: capitalizeWords(namePart), quantityValue: '1', unit: 'bag' };
        }
        if (pUnit === 'piece') {
          return { success: true, name: capitalizeWords(namePart), quantityValue: '1', unit: 'pcs' };
        }
        if (pUnit === 'kg') {
          return { success: true, name: capitalizeWords(namePart), quantityValue: '1', unit: 'kg' };
        }
        if (pUnit === 'gram') {
          return { success: true, name: capitalizeWords(namePart), quantityValue: '100', unit: 'g' };
        }
        // Ambiguous portion like "a handful", "one bowl" -> client-side regex cannot reliably parse exact grams
        return { success: false, name: trimmed, quantityValue: '', unit: 'kg' };
      }
    }

    if (namePart && (rawNum || rawUnit)) {
      let mappedUnit: UnitType = 'kg';
      if (['kg', 'kilo', 'kilogram', 'kilograms'].includes(rawUnit)) mappedUnit = 'kg';
      else if (['g', 'gram', 'grams'].includes(rawUnit)) mappedUnit = 'g';
      else if (['l', 'liter', 'liters', 'litre', 'litres'].includes(rawUnit)) mappedUnit = 'L';
      else if (['ml', 'milliliter', 'milliliters'].includes(rawUnit)) mappedUnit = 'ml';
      else if (['pcs', 'pc', 'piece', 'pieces'].includes(rawUnit)) mappedUnit = 'pcs';
      else if (['bunch', 'bunches'].includes(rawUnit)) mappedUnit = 'bunch';
      else if (['bag', 'bags'].includes(rawUnit)) mappedUnit = 'bag';

      // Convert fractions like "1/2" into decimal values (e.g. "0.50")
      let numVal = rawNum;
      if (rawNum.includes('/')) {
        const [num, den] = rawNum.split('/').map(Number);
        if (den) numVal = (num / den).toFixed(2);
      }

      return {
        success: true,
        name: capitalizeWords(namePart),
        quantityValue: numVal || '1',
        unit: mappedUnit,
      };
    }
  }

  return { success: false, name: trimmed, quantityValue: '', unit: 'kg' };
}

/**
 * Maps a food name string to the closest `UnpackagedCategory` using keyword regex rules.
 *
 * @param name - Food item name or phrase.
 * @returns Best matching `UnpackagedCategory` (defaults to `'Other Unpackaged Food'`).
 */
export function inferCategoryFromName(name: string): UnpackagedCategory {
  const n = name.toLowerCase();
  if (/\b(rice|oat|oats|wheat|barley|quinoa|grain|grains|flour|pasta)\b/.test(n)) return 'Grains & Rice';
  if (/\b(spinach|broccoli|carrot|carrots|tomato|tomatoes|onion|onions|potato|potatoes|lettuce|cabbage|cucumber|pepper|peppers|kale|garlic)\b/.test(n)) return 'Vegetables';
  if (/\b(apple|apples|banana|bananas|orange|oranges|berry|berries|grape|grapes|mango|melon|lemon|peach|pear)\b/.test(n)) return 'Fruits';
  if (/\b(chicken|beef|pork|turkey|lamb|mutton|meat|steak|breast|poultry)\b/.test(n)) return 'Meat & Poultry';
  if (/\b(salmon|fish|tuna|shrimp|prawn|prawns|crab|lobster|cod|tilapia|seafood)\b/.test(n)) return 'Fish & Seafood';
  if (/\b(milk|egg|eggs|cheese|yogurt|yoghurt|butter|cream|dairy)\b/.test(n)) return 'Dairy & Eggs';
  if (/\b(sugar|sweetener|honey|maple|syrup|jaggery)\b/.test(n)) return 'Sugar & Sweeteners';
  if (/\b(lentil|lentils|chickpea|chickpeas|bean|beans|pulse|pulses|dal|dhal)\b/.test(n)) return 'Legumes & Pulses';
  if (/\b(almond|almonds|walnut|walnuts|cashew|cashews|peanut|peanuts|nut|nuts|seed|seeds|chia)\b/.test(n)) return 'Nuts & Seeds';
  if (/\b(cilantro|coriander|basil|parsley|mint|rosemary|thyme|spice|spices|cinnamon|turmeric|cumin|herb|herbs)\b/.test(n)) return 'Herbs & Spices';
  return 'Other Unpackaged Food';
}
