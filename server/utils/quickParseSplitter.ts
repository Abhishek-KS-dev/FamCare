/**
 * Deterministic multi-item grocery list splitter and rule-based quantity/unit parser
 * supporting English, Malayalam script, and Manglish lists.
 * Shared across `server/routes/products.routes.ts`, tests, and frontend utilities without
 * any Node-only or browser-only dependencies so both environments produce identical results.
 */
import type { QuickParseItem, QuickParseParsedItem } from '../types.ts';
import { MALAYALAM_SCRIPT_REGEX, resolveMalayalamFoodName } from './malayalamFoodDict.ts';

export const MAX_QUICK_PARSE_CHARS = 2000;
export const MAX_QUICK_PARSE_ITEMS = 30;

export interface SplitAndParseResult {
  items: QuickParseItem[];
  rawText: string;
  truncated: boolean;
}

export interface SplitAndParseOptions {
  maxChars?: number;
  maxItems?: number;
}

const NUMBER_WORDS: Record<string, number> = {
  // English numbers & fractions
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  couple: 2,
  pair: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  half: 0.5,
  quarter: 0.25,

  // Malayalam script numbers
  'ഒന്ന്': 1,
  'ഒരു': 1,
  'രണ്ട്': 2,
  'മൂന്ന്': 3,
  'നാല്': 4,
  'അഞ്ച്': 5,
  'ആറ്': 6,
  'ഏഴ്': 7,
  'എട്ട്': 8,
  'ഒമ്പത്': 9,
  'പത്ത്': 10,
  'അര': 0.5,
  'ഒന്നര': 1.5,
  'രണ്ടര': 2.5,
  'കാൽ': 0.25,
  'മുക്കാൽ': 0.75,

  // Manglish numbers
  onnu: 1,
  oru: 1,
  randu: 2,
  moonnu: 3,
  moonn: 3,
  naalu: 4,
  naal: 4,
  anchu: 5,
  anju: 5,
  aaru: 6,
  ezhu: 7,
  ettu: 8,
  ombathu: 9,
  patthu: 10,
  ara: 0.5,
  onnara: 1.5,
  randara: 2.5,
  kaal: 0.25,
  mukkaal: 0.75,
};

const UNIT_ALIASES: Record<string, { unit: string; packagedUnit: boolean }> = {
  // Weight: kg
  kg: { unit: 'kg', packagedUnit: false },
  kgs: { unit: 'kg', packagedUnit: false },
  kilo: { unit: 'kg', packagedUnit: false },
  kilos: { unit: 'kg', packagedUnit: false },
  kilogram: { unit: 'kg', packagedUnit: false },
  kilograms: { unit: 'kg', packagedUnit: false },
  'കിലോ': { unit: 'kg', packagedUnit: false },
  'കിലൊ': { unit: 'kg', packagedUnit: false },
  'കിലോഗ്രാം': { unit: 'kg', packagedUnit: false },

  // Weight: g
  g: { unit: 'g', packagedUnit: false },
  gm: { unit: 'g', packagedUnit: false },
  gms: { unit: 'g', packagedUnit: false },
  gram: { unit: 'g', packagedUnit: false },
  grams: { unit: 'g', packagedUnit: false },
  'ഗ്രാം': { unit: 'g', packagedUnit: false },
  'ഗ്രാംസ്': { unit: 'g', packagedUnit: false },

  // Volume: L
  l: { unit: 'L', packagedUnit: false },
  ltr: { unit: 'L', packagedUnit: false },
  ltrs: { unit: 'L', packagedUnit: false },
  liter: { unit: 'L', packagedUnit: false },
  liters: { unit: 'L', packagedUnit: false },
  litre: { unit: 'L', packagedUnit: false },
  litres: { unit: 'L', packagedUnit: false },
  littar: { unit: 'L', packagedUnit: false },
  'ലിറ്റർ': { unit: 'L', packagedUnit: false },
  'ലിറ്റര്': { unit: 'L', packagedUnit: false },
  'ലിറ്റർസ്': { unit: 'L', packagedUnit: false },

  // Volume: ml
  ml: { unit: 'ml', packagedUnit: false },
  mls: { unit: 'ml', packagedUnit: false },
  milliliter: { unit: 'ml', packagedUnit: false },
  milliliters: { unit: 'ml', packagedUnit: false },
  millilitre: { unit: 'ml', packagedUnit: false },
  millilitres: { unit: 'ml', packagedUnit: false },
  'മില്ലി': { unit: 'ml', packagedUnit: false },
  'മില്ലിലിറ്റർ': { unit: 'ml', packagedUnit: false },

  // Count & packaged containers: pcs
  pc: { unit: 'pcs', packagedUnit: false },
  pcs: { unit: 'pcs', packagedUnit: false },
  piece: { unit: 'pcs', packagedUnit: false },
  pieces: { unit: 'pcs', packagedUnit: false },
  'എണ്ണം': { unit: 'pcs', packagedUnit: false },
  'കഷണം': { unit: 'pcs', packagedUnit: false },
  ennam: { unit: 'pcs', packagedUnit: false },
  enam: { unit: 'pcs', packagedUnit: false },
  pack: { unit: 'pcs', packagedUnit: true },
  packs: { unit: 'pcs', packagedUnit: true },
  packet: { unit: 'pcs', packagedUnit: true },
  packets: { unit: 'pcs', packagedUnit: true },
  pkt: { unit: 'pcs', packagedUnit: true },
  pkts: { unit: 'pcs', packagedUnit: true },
  'പാക്കറ്റ്': { unit: 'pcs', packagedUnit: true },
  'പാക്കറ്റുകൾ': { unit: 'pcs', packagedUnit: true },
  bottle: { unit: 'pcs', packagedUnit: true },
  bottles: { unit: 'pcs', packagedUnit: true },
  kuppi: { unit: 'pcs', packagedUnit: true },
  'കുപ്പി': { unit: 'pcs', packagedUnit: true },
  can: { unit: 'pcs', packagedUnit: true },
  cans: { unit: 'pcs', packagedUnit: true },
  tin: { unit: 'pcs', packagedUnit: true },
  tins: { unit: 'pcs', packagedUnit: true },
  jar: { unit: 'pcs', packagedUnit: true },
  jars: { unit: 'pcs', packagedUnit: true },
  box: { unit: 'pcs', packagedUnit: true },
  boxes: { unit: 'pcs', packagedUnit: true },
  carton: { unit: 'pcs', packagedUnit: true },
  cartons: { unit: 'pcs', packagedUnit: true },
  pouch: { unit: 'pcs', packagedUnit: true },
  pouches: { unit: 'pcs', packagedUnit: true },
  sachet: { unit: 'pcs', packagedUnit: true },
  sachets: { unit: 'pcs', packagedUnit: true },
  bar: { unit: 'pcs', packagedUnit: true },
  bars: { unit: 'pcs', packagedUnit: true },
  loaf: { unit: 'pcs', packagedUnit: true },
  loaves: { unit: 'pcs', packagedUnit: true },

  // Bunch
  bunch: { unit: 'bunch', packagedUnit: false },
  bunches: { unit: 'bunch', packagedUnit: false },
  'കുല': { unit: 'bunch', packagedUnit: false },
  'കെട്ട്': { unit: 'bunch', packagedUnit: false },
  kula: { unit: 'bunch', packagedUnit: false },
  kettu: { unit: 'bunch', packagedUnit: false },

  // Bag
  bag: { unit: 'bag', packagedUnit: false },
  bags: { unit: 'bag', packagedUnit: false },
  sack: { unit: 'bag', packagedUnit: false },
  'ചാക്ക്': { unit: 'bag', packagedUnit: false },
  'സഞ്ചി': { unit: 'bag', packagedUnit: false },
  chaakku: { unit: 'bag', packagedUnit: false },
  sanchi: { unit: 'bag', packagedUnit: false },
};

const UNIT_PATTERN = Object.keys(UNIT_ALIASES)
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

const PACKAGED_PRODUCT_REGEX =
  /\b(maggi|noodle|noodles|biscuit|biscuits|cookie|cookies|chips|mixture|chocolate|cola|soda|coke|pepsi|ketchup|sauce|cornflakes|flakes|mayo|mayonnaise|jam|wafer|wafers|lays|kurkure|parle|britannia|amul|milma|nestle|kellogg|bread|bun|pasta|nutella|juice)\b/i;

/**
 * Formats a numeric quantity concisely (`0.5` -> `'0.5'`, `2.0` -> `'2'`, `250.0` -> `'250'`).
 *
 * @param value - Positive numeric quantity.
 * @returns Clean string representation suitable for `<input>` values.
 */
function formatQuantity(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '1';
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Title-cases Latin words in a food name while keeping Malayalam Unicode words untouched.
 *
 * @param value - Raw product name phrase.
 * @returns Normalized food name.
 */
function normalizeFoodName(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((word) =>
      MALAYALAM_SCRIPT_REGEX.test(word)
        ? word
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    )
    .join(' ');
}

/**
 * Expands fused Malayalam and Manglish quantity-unit compounds (such as `"അരക്കിലോ"` or `"arakkilo"`)
 * into space-separated tokens so standard quantity/unit rules match them cleanly.
 *
 * @param text - Raw segment string.
 * @returns Normalized segment string.
 */
function normalizeMalayalamCompounds(text: string): string {
  return text
    .replace(/(?:അരക്കിലോ|അരകിലോ|അരക്കിലൊ)/g, 'അര കിലോ')
    .replace(/(?:ഒന്നരക്കിലോ|ഒന്നരകിലോ)/g, 'ഒന്നര കിലോ')
    .replace(/(?:കാൽക്കിലോ|കാൽകിലോ)/g, 'കാൽ കിലോ')
    .replace(/(?:അരലിറ്റർ|അരലിറ്റര്)/g, 'അര ലിറ്റർ')
    .replace(/(?:ഒന്നരലിറ്റർ|ഒന്നരലിറ്റര്)/g, 'ഒന്നര ലിറ്റർ')
    .replace(/\barak+ilo(?:gram)?\b/gi, 'ara kilo')
    .replace(/\bonnarak+ilo(?:gram)?\b/gi, 'onnara kilo')
    .replace(/\bkaalk*ilo(?:gram)?\b/gi, 'kaal kilo')
    .replace(/\baralit(?:re|er|tar)\b/gi, 'ara litre')
    .replace(/\bonnaralit(?:re|er|tar)\b/gi, 'onnara litre');
}

/**
 * Maps a parsed English food name to one of FamCare's `UNPACKAGED_CATEGORIES` labels.
 *
 * @param englishName - Standardized English item name.
 * @returns Category string matching manual entry dropdown options.
 */
export function inferQuickParseCategory(englishName: string): string {
  const n = englishName.toLowerCase();
  if (
    /\b(rice|basmati|oat|oats|wheat|atta|maida|suji|rava|semolina|flattened rice|puttu|idli|dosa|appam|parotta|barley|quinoa|grain|grains|flour|pasta|noodle|noodles|maggi)\b/.test(
      n
    )
  ) {
    return 'Grains & Rice';
  }
  if (
    /\b(apple|apples|banana|bananas|mango|mangoes|jackfruit|pineapple|papaya|orange|oranges|berry|berries|grape|grapes|guava|watermelon|fruit|fruits|lemon|lime|pomegranate)\b/.test(
      n
    )
  ) {
    return 'Fruits';
  }
  if (
    /\b(onion|onions|shallots|tomato|tomatoes|potato|potatoes|tapioca|yam|taro|spinach|carrot|broccoli|okra|eggplant|gourd|pumpkin|drumstick|coriander leaves|curry leaves|vegetable|vegetables|cabbage|garlic|ginger|cucumber|green chili|green beans)\b/.test(
      n
    )
  ) {
    return 'Vegetables';
  }
  if (/\b(milk|curd|buttermilk|yogurt|cheese|butter|ghee|paneer|cream|egg|eggs|dairy)\b/.test(n)) {
    return 'Dairy & Eggs';
  }
  if (/\b(chicken|mutton|lamb|beef|pork|meat|poultry)\b/.test(n)) {
    return 'Meat & Poultry';
  }
  if (
    /\b(fish|sardine|mackerel|king fish|pearl spot|salmon|tuna|prawn|prawns|shrimp|crab|squid|seafood)\b/.test(
      n
    )
  ) {
    return 'Fish & Seafood';
  }
  if (
    /\b(dal|lentil|lentils|bean|beans|gram|chickpea|chickpeas|cowpea|legume|pulse|pulses|soy|soya)\b/.test(
      n
    )
  ) {
    return 'Legumes & Pulses';
  }
  if (
    /\b(almond|almonds|walnut|cashew|peanuts|peanut|pistachio|raisin|raisins|seed|seeds|chia|flax|nut|nuts|coconut)\b/.test(
      n
    )
  ) {
    return 'Nuts & Seeds';
  }
  if (/\b(sugar|jaggery|honey|syrup|sweetener)\b/.test(n)) {
    return 'Sugar & Sweeteners';
  }
  if (
    /\b(turmeric|cumin|chili|pepper|salt|masala|spice|spices|herb|herbs|cinnamon|cardamom|cloves|mustard|fenugreek|coriander)\b/.test(
      n
    )
  ) {
    return 'Herbs & Spices';
  }
  return 'Other Unpackaged Food';
}

/**
 * Parses a numeric, mixed-fraction, simple-fraction, English, Malayalam, or Manglish quantity expression.
 *
 * @param expr - Raw quantity token such as `'2'`, `'1/2'`, `'half a'`, `'അര'`, `'ഒന്നര'`, or `'randu'`.
 * @returns Numeric value or `null` when unrecognized.
 */
function parseQuantityExpression(expr: string): number | null {
  const cleaned = expr
    .toLowerCase()
    .replace(/(?:^|\s)(?:of|a|an)(?=$|\s)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    const rawLower = expr.trim().toLowerCase();
    return rawLower === 'a' || rawLower === 'an' ? 1 : null;
  }

  // Mixed fraction: e.g., "1 1/2"
  const mixedMatch = cleaned.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedMatch) {
    const whole = Number(mixedMatch[1]);
    const num = Number(mixedMatch[2]);
    const den = Number(mixedMatch[3]);
    if (den > 0) return whole + num / den;
  }

  // Simple fraction: e.g., "1/2", "3/4"
  const fracMatch = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0) return num / den;
  }

  // Decimal or integer: e.g., "2", "2.5", "250"
  const numMatch = cleaned.match(/^(\d+(?:\.\d+)?)$/);
  if (numMatch) {
    return Number(numMatch[1]);
  }

  if (cleaned === 'three quarters' || cleaned === 'three fourths') return 0.75;
  if (cleaned === 'one fourth' || cleaned === 'one quarter') return 0.25;
  if (cleaned in NUMBER_WORDS) {
    return NUMBER_WORDS[cleaned];
  }

  return null;
}

/**
 * Parses a single grocery item segment (English, Malayalam script, or Manglish) into structured fields
 * including both the cleaned display `name` and standardized `englishName` for dataset matching.
 *
 * @param rawSegment - Trimmed single item text such as `"2 കിലോ അരി"`, `"arakkilo kappa"`, or `"half a litre milk"`.
 * @returns Parsed fields for the segment.
 */
export function parseSingleGrocerySegment(rawSegment: string): QuickParseParsedItem {
  let working = normalizeMalayalamCompounds(
    rawSegment
      .replace(/^[-*•\u2022]\s*/, '')
      .replace(/^\d+[.)]\s+/, '')
      .replace(/^(?:buy|get|add|need|want|also|please)\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim()
  );

  let quantityValue = '1';
  let unit = 'pcs';
  let name = working;
  let packagedFromUnit = false;
  let hasExplicitQuantityOrUnit = false;

  const qtyWordAlternation =
    'three\\s+quarters|three\\s+fourths|one\\s+fourth|one\\s+quarter|half\\s+(?:a|an)|quarter\\s+(?:a|an)|(?:a\\s+)?couple(?:\\s+of)?|half|quarter|a|an|one|two|three|four|five|six|seven|eight|nine|ten|ഒന്ന്|ഒരു|രണ്ട്|മൂന്ന്|നാല്|അഞ്ച്|ആറ്|ഏഴ്|എട്ട്|ഒമ്പത്|പത്ത്|അര|ഒന്നര|രണ്ടര|കാൽ|മുക്കാൽ|onnu|oru|randu|moonnu|moonn|naalu|naal|anchu|anju|aaru|ezhu|ettu|ombathu|patthu|ara|onnara|randara|kaal|mukkaal';

  const qtyNumAlternation = '\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?';
  const qtyTokenPattern = `(?:${qtyWordAlternation}|${qtyNumAlternation})`;

  // 1. Dozen ("a dozen eggs", "ഒരു ഡസൻ മുട്ട", "2 dozen bananas")
  const leadingDozenRe = new RegExp(
    `^(?:(${qtyTokenPattern})\\s+)?(?:dozen|dozens|ഡസൻ|ഡസൻസ്)(?:\\s+of)?\\s+(.+)$`,
    'i'
  );
  const trailingDozenRe = new RegExp(
    `^(.+?)\\s+(?:(${qtyTokenPattern})\\s+)?(?:dozen|dozens|ഡസൻ|ഡസൻസ്)$`,
    'i'
  );

  const leadingDozen = working.match(leadingDozenRe);
  const trailingDozen = !leadingDozen ? working.match(trailingDozenRe) : null;

  if (leadingDozen) {
    const mult = leadingDozen[1] ? (parseQuantityExpression(leadingDozen[1]) ?? 1) : 1;
    quantityValue = formatQuantity(mult * 12);
    unit = 'pcs';
    name = leadingDozen[2];
    hasExplicitQuantityOrUnit = true;
  } else if (trailingDozen) {
    const mult = trailingDozen[2] ? (parseQuantityExpression(trailingDozen[2]) ?? 1) : 1;
    quantityValue = formatQuantity(mult * 12);
    unit = 'pcs';
    name = trailingDozen[1];
    hasExplicitQuantityOrUnit = true;
  } else {
    // 2. Leading numeric or word quantity + unit (note: Unicode-safe boundaries instead of \b)
    // Numeric quantities allow optional space before ASCII unit ("500g spinach"), word quantities require whitespace.
    const leadingNumericUnitRe = new RegExp(
      `^(${qtyNumAlternation})\\s*(${UNIT_PATTERN})(?=\\s|$)(?:\\s+of)?\\s+(.+)$`,
      'i'
    );
    const leadingWordUnitRe = new RegExp(
      `^(${qtyWordAlternation})\\s+(${UNIT_PATTERN})(?=\\s|$)(?:\\s+of)?\\s+(.+)$`,
      'i'
    );
    const trailingNumericUnitRe = new RegExp(
      `^(.+?)\\s+(${qtyNumAlternation})\\s*(${UNIT_PATTERN})$`,
      'i'
    );
    const trailingWordUnitRe = new RegExp(
      `^(.+?)\\s+(${qtyWordAlternation})\\s+(${UNIT_PATTERN})$`,
      'i'
    );
    const leadingQtyOnlyRe = new RegExp(`^(${qtyTokenPattern})\\s+(?:of\\s+)?(.+)$`, 'i');

    const leadingMatch = working.match(leadingNumericUnitRe) || working.match(leadingWordUnitRe);
    const trailingMatch = !leadingMatch
      ? working.match(trailingNumericUnitRe) || working.match(trailingWordUnitRe)
      : null;

    if (leadingMatch) {
      const parsedQty = parseQuantityExpression(leadingMatch[1]);
      const unitMeta = UNIT_ALIASES[leadingMatch[2].toLowerCase()];
      if (parsedQty !== null && unitMeta) {
        quantityValue = formatQuantity(parsedQty);
        unit = unitMeta.unit;
        packagedFromUnit = unitMeta.packagedUnit;
        name = leadingMatch[3];
        hasExplicitQuantityOrUnit = true;
      }
    } else if (trailingMatch) {
      const parsedQty = parseQuantityExpression(trailingMatch[2]);
      const unitMeta = UNIT_ALIASES[trailingMatch[3].toLowerCase()];
      if (parsedQty !== null && unitMeta) {
        quantityValue = formatQuantity(parsedQty);
        unit = unitMeta.unit;
        packagedFromUnit = unitMeta.packagedUnit;
        name = trailingMatch[1];
        hasExplicitQuantityOrUnit = true;
      }
    } else {
      // 3. Leading quantity without explicit unit ("a couple of apples", "6 bananas", "രണ്ട് തേങ്ങ")
      const qtyOnlyMatch = working.match(leadingQtyOnlyRe);
      if (qtyOnlyMatch) {
        const rawQtyToken = qtyOnlyMatch[1].trim().toLowerCase();
        const parsedQty = parseQuantityExpression(qtyOnlyMatch[1]);
        const isWeakArticle = rawQtyToken === 'a' || rawQtyToken === 'an';
        if (parsedQty !== null && !isWeakArticle) {
          quantityValue = formatQuantity(parsedQty);
          unit = 'pcs';
          name = qtyOnlyMatch[2];
          hasExplicitQuantityOrUnit = true;
        }
      }
    }
  }

  name = name.replace(/^of\s+/i, '').replace(/[.!?:;]+$/, '').trim();
  const translatedResolution = resolveMalayalamFoodName(name || working);
  const normalizedName = normalizeFoodName(translatedResolution.displayName || name || working);
  const englishName = normalizeFoodName(translatedResolution.englishName || normalizedName);
  const category = inferQuickParseCategory(englishName);
  const isPackagedLikely =
    packagedFromUnit ||
    PACKAGED_PRODUCT_REGEX.test(englishName) ||
    PACKAGED_PRODUCT_REGEX.test(normalizedName);

  // Malayalam/Manglish rules without an explicit quantity or dictionary hit stay lower confidence so UI highlights them.
  const hasUntranslatedMalayalam = MALAYALAM_SCRIPT_REGEX.test(englishName);
  let confidence = 0.72;
  if (normalizedName.length < 2) {
    confidence = 0.35;
  } else if (hasUntranslatedMalayalam) {
    confidence = 0.45;
  } else if (hasExplicitQuantityOrUnit) {
    confidence = 0.9;
  }

  return {
    name: normalizedName,
    englishName,
    quantityValue,
    unit,
    category,
    isPackagedLikely,
    confidence,
  };
}

/**
 * Splits a multi-item grocery string (English, Malayalam script, Manglish, or mixed) into
 * normalized items using deterministic separator, fraction, and unit rules.
 *
 * @param inputText - Raw multi-item grocery text.
 * @param options - Optional length/item limits (defaults: `2000` chars, `30` items).
 * @returns `{ items, rawText, truncated }` ready for Gemini enhancement or dataset matching.
 */
export function splitAndParseGroceryList(
  inputText: string,
  options: SplitAndParseOptions = {}
): SplitAndParseResult {
  const maxChars = options.maxChars ?? MAX_QUICK_PARSE_CHARS;
  const maxItems = options.maxItems ?? MAX_QUICK_PARSE_ITEMS;

  if (typeof inputText !== 'string') {
    return { items: [], rawText: '', truncated: false };
  }

  const trimmedInput = inputText.trim();
  if (!trimmedInput) {
    return { items: [], rawText: '', truncated: false };
  }

  let truncated = false;
  let boundedText = trimmedInput;
  if (boundedText.length > maxChars) {
    boundedText = boundedText.slice(0, maxChars).trim();
    truncated = true;
  }

  // Split on punctuation, English connectors ("and", "plus", "then"), Malayalam connectors
  // ("പിന്നെ", "കൂടാതെ", standalone "ഉം", and agglutinated "-ും " coordinated endings).
  const rawSegments = boundedText
    .split(
      /\s*(?:,|\r?\n|;|&|\band\b|\bplus\b|\bthen\b)\s*|(?<=^|\s)(?:പിന്നെ|കൂടാതെ|ഉം|pinne|koodathe)(?=\s|$)|(?<=\S\u0d41\u0d02)\s+(?=\S)/gi
    )
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const limitedSegments = rawSegments.slice(0, maxItems);
  if (rawSegments.length > maxItems) {
    truncated = true;
  }

  const items: QuickParseItem[] = [];
  for (let i = 0; i < limitedSegments.length; i++) {
    const rawSegment = limitedSegments[i];
    const parsed = parseSingleGrocerySegment(rawSegment);
    if (!parsed.name) continue;

    items.push({
      id: `qp-${i + 1}`,
      rawText: rawSegment,
      parsed,
      match: {
        source: 'none',
        product: null,
        confidence: 0,
      },
      alternatives: [],
      needsReview: true,
    });
  }

  return {
    items,
    rawText: boundedText,
    truncated,
  };
}
