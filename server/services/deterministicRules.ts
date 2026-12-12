/**
 * Deterministic food safety, nutrition traffic-light, allergy/dietary screening, and
 * healthier-alternative ranking rules. Runs strictly on the backend without AI guessing
 * so safety decisions stay repeatable and private family profiles never leave the server.
 * Used by `server/services/foodIntelligenceAgent.ts` and `server/routes/api.ts`.
 */
import type {
  AlternativeRecommendation,
  AlternativeSearchResult,
  CompatibilityConflict,
  FamilyCompatibilityResult,
  FamilyMemberRecord,
  GroupCompatibilitySummary,
  IngredientAnalysisResult,
  NutrientObservation,
  NutritionalAnalysisResult,
  ProductData,
} from '../types.ts';

// Comprehensive deterministic synonym dictionaries for allergen & dietary rule checks.
const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  peanut: ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'arachis', 'monkey nut'],
  'tree nuts': [
    'almond',
    'almonds',
    'hazelnut',
    'hazelnuts',
    'walnut',
    'walnuts',
    'cashew',
    'cashews',
    'pecan',
    'pecans',
    'pistachio',
    'pistachios',
    'macadamia',
    'brazil nut',
    'pine nut',
    'tree nut',
    'tree nuts',
    'praline',
    'marzipan',
    'nougat',
  ],
  milk: [
    'milk',
    'dairy',
    'whey',
    'casein',
    'caseinate',
    'lactose',
    'cream',
    'butter',
    'buttermilk',
    'ghee',
    'cheese',
    'yogurt',
    'yoghurt',
    'skimmed milk',
    'milk powder',
    'milkfat',
    'curd',
  ],
  lactose: ['lactose', 'milk', 'whey', 'cream', 'buttermilk', 'milk powder', 'yogurt', 'yoghurt', 'cheese', 'dairy'],
  egg: ['egg', 'eggs', 'albumen', 'albumin', 'ovalbumin', 'mayonnaise', 'meringue', 'lysozyme'],
  soy: ['soy', 'soya', 'soybean', 'soybeans', 'tofu', 'edamame', 'miso', 'tempeh', 'soy lecithin', 'soya lecithin'],
  wheat: ['wheat', 'durum', 'semolina', 'spelt', 'kamut', 'bulgur', 'couscous', 'farina', 'wheat flour'],
  gluten: ['gluten', 'wheat', 'barley', 'rye', 'spelt', 'malt', 'triticale', 'semolina', 'durum', 'farro'],
  fish: ['fish', 'anchovy', 'anchovies', 'cod', 'salmon', 'tuna', 'sardine', 'mackerel', 'haddock', 'tilapia', 'pollock', 'fish sauce'],
  shellfish: ['shellfish', 'shrimp', 'prawn', 'prawns', 'crab', 'lobster', 'crayfish', 'crustacean', 'crustaceans', 'clam', 'mussel', 'oyster', 'scallop', 'squid', 'calamari'],
  sesame: ['sesame', 'tahini', 'sesame seed', 'sesame oil', 'benne'],
  mustard: ['mustard', 'mustard seed', 'mustard flour'],
  celery: ['celery', 'celeriac', 'celery salt'],
  lupin: ['lupin', 'lupine'],
  sulfites: ['sulfite', 'sulfites', 'sulphite', 'sulphites', 'sulfur dioxide', 'sulphur dioxide', 'e220', 'e221', 'e222', 'e223', 'e224', 'e228'],
};

const DIETARY_RESTRICTION_FORBIDDEN: Record<string, string[]> = {
  vegetarian: [
    'beef',
    'pork',
    'chicken',
    'turkey',
    'lamb',
    'mutton',
    'bacon',
    'ham',
    'sausage',
    'meat',
    'poultry',
    'veal',
    'gelatin',
    'gelatine',
    'lard',
    'tallow',
    'suet',
    'fish',
    'anchovy',
    'anchovies',
    'salmon',
    'tuna',
    'shrimp',
    'prawn',
    'crab',
    'lobster',
    'shellfish',
    'carmine',
    'e120',
    'rennet',
  ],
  vegan: [
    'beef',
    'pork',
    'chicken',
    'turkey',
    'lamb',
    'bacon',
    'ham',
    'meat',
    'gelatin',
    'gelatine',
    'lard',
    'fish',
    'anchovy',
    'salmon',
    'tuna',
    'shrimp',
    'milk',
    'dairy',
    'whey',
    'casein',
    'lactose',
    'cream',
    'butter',
    'ghee',
    'cheese',
    'yogurt',
    'egg',
    'eggs',
    'albumen',
    'honey',
    'beeswax',
    'e901',
    'carmine',
    'e120',
    'shellac',
  ],
  'gluten-free': ALLERGEN_SYNONYMS.gluten,
  'gluten restriction': ALLERGEN_SYNONYMS.gluten,
  'dairy-free': ALLERGEN_SYNONYMS.milk,
  'lactose-free': ALLERGEN_SYNONYMS.lactose,
  'lactose intolerance': ALLERGEN_SYNONYMS.lactose,
  halal: ['pork', 'bacon', 'ham', 'lard', 'gelatin', 'gelatine', 'alcohol', 'wine', 'beer', 'rum', 'brandy', 'whisky', 'whiskey'],
  kosher: ['pork', 'bacon', 'ham', 'lard', 'shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'clam', 'oyster', 'mussel'],
  'nut-free': [...ALLERGEN_SYNONYMS.peanut, ...ALLERGEN_SYNONYMS['tree nuts']],
  'alcohol-free': ['alcohol', 'wine', 'beer', 'rum', 'brandy', 'whisky', 'whiskey', 'vodka', 'gin', 'ethanol', 'liquor'],
  'caffeine-free': ['caffeine', 'coffee', 'espresso', 'guarana', 'cola', 'energy drink', 'green tea extract', 'tea extract', 'yerba mate'],
  'low-purine': [
    'liver',
    'kidney',
    'organ meat',
    'sweetbread',
    'anchovy',
    'anchovies',
    'sardine',
    'sardines',
    'mackerel',
    'herring',
    'shrimp',
    'prawn',
    'prawns',
    'crab',
    'lobster',
    'shellfish',
    'mussel',
    'clam',
    'scallop',
    'yeast extract',
    'beer',
    'alcohol',
    'mutton',
    'beef',
    'pork',
    'lamb',
  ],
};

// Profile labels intentionally marked checked: false in healthConditions.json because the
// app's per-100g nutrition schema does not track micronutrients (potassium, phosphorus, iron, calcium, iodine, folate) or FODMAP processing.
const UNCHECKED_PROFILE_TERMS = new Set([
  'low-potassium',
  'low-phosphorus',
  'iodine-rich',
  'high-iron',
  'high-calcium',
  'folate-rich',
  'low-fodmap',
]);

const SUPPORTED_NUTRITIONAL_PREF_MATCHERS = [
  'low-saturated-fat',
  'low saturated fat',
  'low-sugar',
  'low sugar',
  'low-sodium',
  'low sodium',
  'low-salt',
  'low salt',
  'low-fat',
  'low fat',
  'low-calorie',
  'low calorie',
  'low-carb',
  'low carb',
  'low-protein',
  'low protein',
  'high-protein',
  'high protein',
  'high-fiber',
  'high fiber',
  'high-fibre',
];

/**
 * Reports whether a curated dietary restriction or nutritional preference string has an
 * automated deterministic rule implemented in `checkFamilyCompatibilityDeterministic`.
 *
 * @param field - Profile list field (`'dietaryRestrictions'` or `'nutritionalPreferences'`).
 * @param label - Entry value (e.g. `'Low-Saturated-Fat'`, `'Low-Potassium'`).
 * @returns `true` if checked automatically by the backend rules engine, `false` otherwise.
 */
export function isRuleSupportedByChecker(
  field: 'dietaryRestrictions' | 'nutritionalPreferences',
  label: string
): boolean {
  const norm = label.trim().toLowerCase();
  if (!norm || UNCHECKED_PROFILE_TERMS.has(norm)) return false;

  if (field === 'dietaryRestrictions') {
    return Object.keys(DIETARY_RESTRICTION_FORBIDDEN).some(
      (dietKey) => norm.includes(dietKey) || dietKey.includes(norm)
    );
  }

  return SUPPORTED_NUTRITIONAL_PREF_MATCHERS.some((key) => norm.includes(key));
}

/**
 * Escapes special regular-expression characters in a user-provided term so it can be
 * matched literally inside `new RegExp(...)`.
 *
 * @param str - Raw food or allergen term.
 * @returns Regex-safe escaped string.
 */
function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Performs a whole-word boundary check to see whether `term` appears in `haystack`
 * without matching partial substrings (for example, `"egg"` will not match `"eggplant"`).
 *
 * @param haystack - Lowercase ingredient list, allergen tags, or product title.
 * @param term - Ingredient or allergen keyword to look for.
 * @returns `true` if `term` appears as a standalone token.
 */
function containsTerm(haystack: string, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  // Require non-alphanumeric boundaries on both sides to prevent false substring hits
  const regex = new RegExp(`(^|[^a-z0-9])${escapeRegExp(clean)}([^a-z0-9]|$)`, 'i');
  return regex.test(haystack);
}

/**
 * Expands a user's allergy or avoidance entry (e.g. `"Peanut Allergy"`) by stripping
 * helper words and adding all matching culinary synonyms from `ALLERGEN_SYNONYMS`.
 *
 * @param rawTerm - Raw profile rule entered by the user.
 * @returns Array of normalized lowercase keywords and synonyms to search for.
 */
function expandProfileTerm(rawTerm: string): string[] {
  const normalized = rawTerm.trim().toLowerCase();
  const terms = new Set<string>([normalized]);

  // Strip helper words like "allergy", "intolerance", "restriction", "free", "preference"
  const stripped = normalized
    .replace(/\b(allergy|allergies|intolerance|restriction|restricted|sensitivity|free|avoid|no)\b/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped && stripped.length >= 2) {
    terms.add(stripped);
  }

  for (const [key, synonyms] of Object.entries(ALLERGEN_SYNONYMS)) {
    if (
      normalized.includes(key) ||
      (stripped && (key.includes(stripped) || stripped.includes(key))) ||
      synonyms.some((s) => s === stripped || s === normalized)
    ) {
      for (const s of synonyms) terms.add(s);
    }
  }

  return Array.from(terms);
}

/**
 * Parses a product's ingredient text into individual items, matches standard allergen
 * groups via `ALLERGEN_SYNONYMS`, extracts E-number additives (like `E322`), and flags
 * missing or suspiciously short ingredient lists.
 *
 * @param product - Normalized `ProductData` item to inspect.
 * @returns Structured `IngredientAnalysisResult` with parsed tokens, allergens, additives, and warnings.
 */
// TOOL 2: Deterministic Ingredient & Allergen Analysis
export function analyzeIngredientsAndAllergens(product: ProductData): IngredientAnalysisResult {
  const rawText = (product.ingredientsText || '').trim();
  const ingredientsAvailable = rawText.length > 0;

  const parsedIngredients = ingredientsAvailable
    ? rawText
        .split(/[,;]+/)
        .map((s) => s.replace(/[_*]/g, '').trim())
        .filter((s) => s.length > 0)
        .slice(0, 60)
    : [];

  const detectedAllergens = new Set<string>();

  for (const tag of product.allergensTags) {
    const clean = tag.trim().toLowerCase();
    if (clean) detectedAllergens.add(clean);
  }

  if (ingredientsAvailable) {
    const lowerText = rawText.toLowerCase();
    for (const [allergenGroup, synonyms] of Object.entries(ALLERGEN_SYNONYMS)) {
      if (synonyms.some((syn) => containsTerm(lowerText, syn))) {
        detectedAllergens.add(allergenGroup);
      }
    }
  }

  const additivesSet = new Set<string>(product.additivesTags.map((a) => a.toUpperCase()));
  if (ingredientsAvailable) {
    // Match European additive codes such as E322, E 300, or E150d
    const eNumberMatches = rawText.match(/(?<!vitamin\s)\bE\s?\d{3}[a-z]?\b/gi) || [];
    for (const match of eNumberMatches) {
      additivesSet.add(match.replace(/\s+/g, '').toUpperCase());
    }
  }

  const notes: string[] = [];
  let incompleteWarning: string | null = null;

  if (!ingredientsAvailable) {
    incompleteWarning =
      'Ingredient list is unavailable for this product. Allergen and dietary detection cannot be considered complete without verified packaging ingredients.';
  } else if (parsedIngredients.length <= 1 && rawText.length < 12) {
    incompleteWarning =
      'Ingredient list appears unusually short or incomplete. Please verify against the physical product packaging.';
  }

  if (detectedAllergens.size > 0) {
    notes.push(`Detected ${detectedAllergens.size} known allergen group(s) from available label/Open Food Facts data.`);
  } else if (ingredientsAvailable) {
    notes.push(
      'No major standard allergens matched in the available ingredient text. Cross-contamination warnings on physical packaging should still be checked.'
    );
  }

  if (additivesSet.size > 0) {
    notes.push(`Identified ${additivesSet.size} food additive code(s): ${Array.from(additivesSet).slice(0, 8).join(', ')}.`);
  }

  return {
    ingredientsAvailable,
    parsedIngredients,
    detectedAllergens: Array.from(detectedAllergens).sort(),
    detectedAdditives: Array.from(additivesSet).sort(),
    incompleteWarning,
    notes,
  };
}

/**
 * Evaluates a product's per-100g nutrition values against transparent UK/WHO traffic-light
 * thresholds (`low`, `moderate`, `high`), keeping any absent fields marked `unavailable`
 * rather than treating missing data as zero.
 * Thresholds: Sugars (>22.5g high, >5g mod), Total Fat (>17.5g high, >3g mod),
 * Sat. Fat (>5g high, >1.5g mod), Sodium (>0.6g high, >0.12g mod), Energy (>=400 kcal high).
 *
 * @param product - Normalized `ProductData` containing `nutriments` per 100g.
 * @returns `NutritionalAnalysisResult` with per-nutrient observations, concerns, and missing list.
 */
// TOOL 3: Deterministic Nutritional Analysis (transparent WHO / UK Traffic Light per-100g rules)
export function analyzeNutrition(product: ProductData): NutritionalAnalysisResult {
  const n = product.nutriments;
  const observations: NutrientObservation[] = [];
  const concerns: string[] = [];
  const missingNutrients: string[] = [];

  /**
   * Evaluates one nutrient value using its threshold classifier, or records it as `unavailable`.
   *
   * @param nutrient - Display label for the nutrient.
   * @param value - Measured amount per 100g, or `null` if missing.
   * @param unit - Measurement unit (`kcal` or `g`).
   * @param classifier - Function mapping numeric value to `low`/`moderate`/`high` and text.
   * @returns Nothing; pushes entries into `observations`, `concerns`, or `missingNutrients`.
   */
  const checkField = (
    nutrient: string,
    value: number | null,
    unit: string,
    classifier: (v: number) => { level: 'low' | 'moderate' | 'high'; observation: string; concern?: string }
  ) => {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      missingNutrients.push(nutrient);
      observations.push({
        nutrient,
        value: null,
        unit,
        level: 'unavailable',
        observation: `${nutrient} data is unavailable for this product.`,
      });
      return;
    }
    const result = classifier(value);
    observations.push({
      nutrient,
      value,
      unit,
      level: result.level,
      observation: result.observation,
    });
    if (result.concern) {
      concerns.push(result.concern);
    }
  };

  checkField('Energy', n.energyKcal, 'kcal', (v) => {
    if (v >= 400) {
      return {
        level: 'high',
        observation: `Energy-dense at ${v} kcal per 100g (>= 400 kcal threshold).`,
        concern: `High energy density (${v} kcal/100g). Consider portion size.`,
      };
    }
    if (v >= 200) {
      return { level: 'moderate', observation: `Moderate energy density at ${v} kcal per 100g.` };
    }
    return { level: 'low', observation: `Lower energy density at ${v} kcal per 100g.` };
  });

  checkField('Sugars', n.sugars, 'g', (v) => {
    if (v > 22.5) {
      return {
        level: 'high',
        observation: `High sugar content at ${v}g per 100g (> 22.5g high threshold).`,
        concern: `High sugar content (${v}g per 100g).`,
      };
    }
    if (v > 5) {
      return { level: 'moderate', observation: `Moderate sugar content at ${v}g per 100g (5g–22.5g range).` };
    }
    return { level: 'low', observation: `Low sugar content at ${v}g per 100g (<= 5g threshold).` };
  });

  checkField('Total Fat', n.fat, 'g', (v) => {
    if (v > 17.5) {
      return {
        level: 'high',
        observation: `High total fat at ${v}g per 100g (> 17.5g high threshold).`,
        concern: `High total fat (${v}g per 100g).`,
      };
    }
    if (v > 3) {
      return { level: 'moderate', observation: `Moderate total fat at ${v}g per 100g (3g–17.5g range).` };
    }
    return { level: 'low', observation: `Low total fat at ${v}g per 100g (<= 3g threshold).` };
  });

  checkField('Saturated Fat', n.saturatedFat, 'g', (v) => {
    if (v > 5) {
      return {
        level: 'high',
        observation: `High saturated fat at ${v}g per 100g (> 5g high threshold).`,
        concern: `High saturated fat (${v}g per 100g).`,
      };
    }
    if (v > 1.5) {
      return { level: 'moderate', observation: `Moderate saturated fat at ${v}g per 100g (1.5g–5g range).` };
    }
    return { level: 'low', observation: `Low saturated fat at ${v}g per 100g (<= 1.5g threshold).` };
  });

  checkField('Sodium', n.sodium, 'g', (v) => {
    if (v > 0.6) {
      return {
        level: 'high',
        observation: `High sodium at ${v}g per 100g (> 0.6g sodium / 1.5g salt threshold).`,
        concern: `High sodium content (${v}g per 100g).`,
      };
    }
    if (v > 0.12) {
      return { level: 'moderate', observation: `Moderate sodium at ${v}g per 100g (0.12g–0.6g range).` };
    }
    return { level: 'low', observation: `Low sodium at ${v}g per 100g (<= 0.12g threshold).` };
  });

  checkField('Protein', n.protein, 'g', (v) => {
    if (v >= 12) {
      return { level: 'high', observation: `Good protein source at ${v}g per 100g (>= 12g).` };
    }
    if (v >= 5) {
      return { level: 'moderate', observation: `Moderate protein at ${v}g per 100g.` };
    }
    return { level: 'low', observation: `Low protein at ${v}g per 100g.` };
  });

  checkField('Carbohydrates', n.carbohydrates, 'g', (v) => {
    if (v >= 50) {
      return { level: 'high', observation: `Carbohydrate-rich at ${v}g per 100g.` };
    }
    if (v >= 15) {
      return { level: 'moderate', observation: `Moderate carbohydrates at ${v}g per 100g.` };
    }
    return { level: 'low', observation: `Low carbohydrates at ${v}g per 100g.` };
  });

  checkField('Fiber', n.fiber, 'g', (v) => {
    if (v >= 6) {
      return { level: 'high', observation: `High dietary fiber at ${v}g per 100g (>= 6g).` };
    }
    if (v >= 3) {
      return { level: 'moderate', observation: `Source of dietary fiber at ${v}g per 100g.` };
    }
    return { level: 'low', observation: `Low dietary fiber at ${v}g per 100g.` };
  });

  const hasAnyNutritionData = observations.some((o) => o.level !== 'unavailable');

  return {
    hasAnyNutritionData,
    observations,
    concerns,
    missingNutrients,
    disclaimer:
      'Nutritional observations are calculated per 100g using transparent reference thresholds (UK/WHO traffic-light guidelines) and are informational only—not medical advice or diagnosis.',
  };
}

/**
 * Screens a product deterministically against a single family member's registered allergies,
 * dietary restrictions (e.g. Vegan, Halal), avoided ingredients, and nutritional preferences
 * (e.g. Low-Sugar <= 12.5g, Low-Sodium <= 0.4g). Privacy barrier: runs locally on the server.
 *
 * @param product - Product being evaluated.
 * @param member - Selected family member profile containing allergies, restrictions, and preferences.
 * @returns `FamilyCompatibilityResult` with status (`CONFLICT`, `CAUTION_INCOMPLETE_DATA`, or `NO_KNOWN_CONFLICTS_FOUND`).
 */
// TOOL 4: Deterministic Family Health Compatibility Checker
// IMPORTANT: Runs strictly on the backend. Gemini NEVER overrides these results.
export function checkFamilyCompatibilityDeterministic(
  product: ProductData,
  member: FamilyMemberRecord
): FamilyCompatibilityResult {
  const ingredientText = (product.ingredientsText || '').toLowerCase();
  const allergenTagText = product.allergensTags.join(', ').toLowerCase();
  const productTitleText = `${product.name} ${product.category || ''}`.toLowerCase();
  const combinedEvidenceText = `${ingredientText} , ${allergenTagText}`.trim();
  const hasIngredients = Boolean(product.ingredientsText && product.ingredientsText.trim().length > 0);

  const conflicts: CompatibilityConflict[] = [];
  const warnings: string[] = [];

  if (!hasIngredients) {
    warnings.push(
      'Ingredient list is missing for this product. Allergen and restriction screening could only check limited metadata and cannot confirm absence of restricted ingredients.'
    );
  }

 // 1. Check Registered Food Allergies (HIGH severity)

// Only compare allergens against the selected member's
// registered allergy profile.

for (const allergy of member.allergies) {
  const terms = expandProfileTerm(allergy);

  const matchedInIngredients = terms.find((term) =>
    containsTerm(ingredientText, term)
  );

  const matchedInAllergenTags = terms.find((term) =>
    containsTerm(allergenTagText, term)
  );

  const matchedInTitle = terms.find((term) =>
    containsTerm(productTitleText, term)
  );

  const matched =
    matchedInIngredients ||
    matchedInAllergenTags ||
    matchedInTitle;

  if (matched) {
    const evidenceSource = matchedInIngredients
      ? `Matched "${matchedInIngredients}" in product ingredients`
      : matchedInAllergenTags
        ? `Matched "${matchedInAllergenTags}" in product allergen information`
        : `Matched "${matchedInTitle}" in product name/category`;

    conflicts.push({
      type: 'allergy',
      severity: 'high',
      ruleTriggered: allergy,
      matchedEvidence: evidenceSource,
      explanation:
        `Contains "${allergy}". ${evidenceSource}.`,
    });
  }
}

  // 2. Check Dietary Restrictions
  for (const restriction of member.dietaryRestrictions) {
    const norm = restriction.trim().toLowerCase();
    if (UNCHECKED_PROFILE_TERMS.has(norm)) {
      continue;
    }
    let forbiddenTerms: string[] = [];

    for (const [dietKey, list] of Object.entries(DIETARY_RESTRICTION_FORBIDDEN)) {
      if (norm.includes(dietKey) || dietKey.includes(norm)) {
        forbiddenTerms = [...forbiddenTerms, ...list];
      }
    }
    if (forbiddenTerms.length === 0) {
      forbiddenTerms = expandProfileTerm(restriction);
    }

    const matched = forbiddenTerms.find(
      (t) => containsTerm(combinedEvidenceText, t) || containsTerm(productTitleText, t)
    );
    if (matched) {
      conflicts.push({
        type: 'dietary_restriction',
        severity: 'high',
        ruleTriggered: restriction,
        matchedEvidence: `Matched "${matched}"`,
        explanation: `Conflicts with registered dietary restriction "${restriction}" (found "${matched}").`,
      });
    }
  }

  // 3. Check Foods to Avoid
  for (const avoidItem of member.foodsToAvoid) {
    const terms = expandProfileTerm(avoidItem);
    const matched = terms.find(
      (t) => containsTerm(combinedEvidenceText, t) || containsTerm(productTitleText, t)
    );
    if (matched) {
      conflicts.push({
        type: 'food_to_avoid',
        severity: 'moderate',
        ruleTriggered: avoidItem,
        matchedEvidence: `Matched "${matched}"`,
        explanation: `Contains "${matched}", which matches "${avoidItem}" in ${member.name}'s foods-to-avoid list.`,
      });
    }
  }

  // 4. Check Nutritional Preferences
  const n = product.nutriments;
  for (const pref of member.nutritionalPreferences) {
    const p = pref.trim().toLowerCase();
    if (UNCHECKED_PROFILE_TERMS.has(p)) {
      continue;
    }
    if (p.includes('low-saturated-fat') || p.includes('low saturated fat')) {
      if (n.saturatedFat === null) {
        warnings.push(`Cannot verify "${pref}" preference because saturated fat values are unavailable.`);
      } else if (n.saturatedFat > 5) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Saturated Fat: ${n.saturatedFat}g / 100g`,
          explanation: `Saturated fat exceeds the low-saturated-fat preference threshold (> 5g / 100g).`,
        });
      }
    } else if (p.includes('low-sugar') || p.includes('low sugar') || p.includes('sugar')) {
      if (n.sugars === null) {
        warnings.push(`Cannot verify "${pref}" preference because sugar values are unavailable.`);
      } else if (n.sugars > 12.5) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Sugars: ${n.sugars}g / 100g`,
          explanation: `Sugar content exceeds the low-sugar preference threshold.`,
        });
      }
    } else if (p.includes('low-sodium') || p.includes('low sodium') || p.includes('low-salt') || p.includes('low salt')) {
      if (n.sodium === null) {
        warnings.push(`Cannot verify "${pref}" preference because sodium values are unavailable.`);
      } else if (n.sodium > 0.4) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Sodium: ${n.sodium}g / 100g`,
          explanation: `Sodium content exceeds the low-sodium preference threshold.`,
        });
      }
    } else if (p.includes('low-fat') || p.includes('low fat')) {
      if (n.fat === null) {
        warnings.push(`Cannot verify "${pref}" preference because fat values are unavailable.`);
      } else if (n.fat > 10) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Total Fat: ${n.fat}g / 100g`,
          explanation: `Total fat exceeds the low-fat preference threshold.`,
        });
      }
    } else if (p.includes('low-calorie') || p.includes('low calorie')) {
      if (n.energyKcal === null) {
        warnings.push(`Cannot verify "${pref}" preference because energy values are unavailable.`);
      } else if (n.energyKcal > 250) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Energy: ${n.energyKcal} kcal / 100g`,
          explanation: `Energy (${n.energyKcal} Calorie exceeds the low-calorie preference threshold.`,
        });
      }
    } else if (p.includes('low-carb') || p.includes('low carb')) {
      if (n.carbohydrates === null) {
        warnings.push(`Cannot verify "${pref}" preference because carbohydrate values are unavailable.`);
      } else if (n.carbohydrates > 25) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Carbohydrates: ${n.carbohydrates}g / 100g`,
          explanation: `Carbohydrates (${n.carbohydrates}g / 100g) exceed the low-carb preference threshold (> 25g / 100g).`,
        });
      }
    } else if (p.includes('low-protein') || p.includes('low protein')) {
      if (n.protein === null) {
        warnings.push(`Cannot verify "${pref}" preference because protein values are unavailable.`);
      } else if (n.protein > 15) {
        conflicts.push({
          type: 'nutritional_preference',
          severity: 'moderate',
          ruleTriggered: pref,
          matchedEvidence: `Protein: ${n.protein}g / 100g`,
          explanation: `Protein (${n.protein}g / 100g) exceeds the protein-controlled preference threshold (> 15g / 100g).`,
        });
      }
    } else if (p.includes('high-protein') || p.includes('high protein')) {
      if (n.protein === null) {
        warnings.push(`Cannot verify "${pref}" preference because protein values are unavailable.`);
      } else if (n.protein < 8) {
        warnings.push(`Product has ${n.protein}g protein/100g, which is below typical high-protein preference (>= 8g/100g).`);
      }
    } else if (p.includes('high-fiber') || p.includes('high fiber') || p.includes('high-fibre')) {
      if (n.fiber === null) {
        warnings.push(`Cannot verify "${pref}" preference because fiber values are unavailable.`);
      } else if (n.fiber < 4) {
        warnings.push(`Product has ${n.fiber}g fiber/100g, which is below typical high-fiber preference (>= 4g/100g).`);
      }
    }
  }

  let status: FamilyCompatibilityResult['status'];
  if (conflicts.length > 0) {
    status = 'CONFLICT';
  } else if (!hasIngredients) {
    status = 'CAUTION_INCOMPLETE_DATA';
  } else {
    status = 'NO_KNOWN_CONFLICTS_FOUND';
  }

  return {
    memberId: member.id,
    memberName: member.name,
    status,
    compatible: conflicts.length === 0 && hasIngredients,
    conflicts,
    warnings,
    checkedAgainst: {
      allergiesCount: member.allergies.length,
      restrictionsCount: member.dietaryRestrictions.length,
      avoidedFoodsCount: member.foodsToAvoid.length,
      preferencesCount: member.nutritionalPreferences.length,
    },
    safetyNotice:
      'Compatibility checks use deterministic rules on available product data. Always read physical packaging for cross-contamination and manufacturer recipe updates.',
  };
}

const STATUS_SEVERITY_ORDER: Record<FamilyCompatibilityResult['status'], number> = {
  CONFLICT: 0,
  CAUTION_INCOMPLETE_DATA: 1,
  NO_KNOWN_CONFLICTS_FOUND: 2,
};

/**
 * Aggregates individual member compatibility results into a household `GroupCompatibilitySummary`,
 * always surfacing `CONFLICT` as the worst status if any member has a conflict.
 *
 * @param results - Array of per-member `FamilyCompatibilityResult` objects.
 * @returns Aggregated `GroupCompatibilitySummary`, or `null` when `results` is empty.
 */
export function summarizeGroupCompatibility(
  results: FamilyCompatibilityResult[]
): GroupCompatibilitySummary | null {
  if (results.length === 0) return null;

  let conflictCount = 0;
  let cautionCount = 0;
  let clearCount = 0;
  const membersWithConflicts: string[] = [];

  for (const r of results) {
    if (r.status === 'CONFLICT') {
      conflictCount++;
      membersWithConflicts.push(r.memberId);
    } else if (r.status === 'CAUTION_INCOMPLETE_DATA') {
      cautionCount++;
    } else {
      clearCount++;
    }
  }

  const worstStatus: FamilyCompatibilityResult['status'] =
    conflictCount > 0
      ? 'CONFLICT'
      : cautionCount > 0
        ? 'CAUTION_INCOMPLETE_DATA'
        : 'NO_KNOWN_CONFLICTS_FOUND';

  return {
    totalMembers: results.length,
    conflictCount,
    cautionCount,
    clearCount,
    worstStatus,
    membersWithConflicts,
  };
}

/**
 * Picks the single highest-severity compatibility result from a list (CONFLICT first, then
 * CAUTION_INCOMPLETE_DATA, then NO_KNOWN_CONFLICTS_FOUND) for backward-compatible callers.
 *
 * @param results - Per-member compatibility results.
 * @returns Worst-status `FamilyCompatibilityResult` or `null` if empty.
 */
export function pickWorstCompatibilityResult(
  results: FamilyCompatibilityResult[]
): FamilyCompatibilityResult | null {
  if (results.length === 0) return null;
  let worst = results[0];
  for (let i = 1; i < results.length; i++) {
    if (STATUS_SEVERITY_ORDER[results[i].status] < STATUS_SEVERITY_ORDER[worst.status]) {
      worst = results[i];
    }
  }
  return worst;
}

/**
 * Runs `checkFamilyCompatibilityDeterministic` across every selected family member,
 * sorts results with conflicts first, and computes `groupSummary` + `worstResult`.
 *
 * @param product - Product being evaluated.
 * @param members - Selected family members (0, 1, or many).
 * @returns `{ memberCompatibility, groupSummary, worstResult }`.
 */
export function checkMultiMemberCompatibilityDeterministic(
  product: ProductData,
  members: FamilyMemberRecord[]
): {
  memberCompatibility: FamilyCompatibilityResult[];
  groupSummary: GroupCompatibilitySummary | null;
  worstResult: FamilyCompatibilityResult | null;
} {
  if (members.length === 0) {
    return { memberCompatibility: [], groupSummary: null, worstResult: null };
  }

  const rawResults = members.map((member) =>
    checkFamilyCompatibilityDeterministic(product, member)
  );
  const memberCompatibility = [...rawResults].sort(
    (a, b) => STATUS_SEVERITY_ORDER[a.status] - STATUS_SEVERITY_ORDER[b.status]
  );
  const groupSummary = summarizeGroupCompatibility(memberCompatibility);
  const worstResult = pickWorstCompatibilityResult(memberCompatibility);

  return { memberCompatibility, groupSummary, worstResult };
}

/**
 * Filters, scores, and ranks alternative Open Food Facts products against a source item
 * for zero, one, or multiple selected family members.
 * When multiple members are selected, prefers candidates compatible with ALL members; if none
 * exist, returns the best partial matches ranked by compatible member count and lists which
 * members still have conflicts.
 *
 * @param sourceProduct - Original product being replaced.
 * @param candidates - Candidate products fetched from Open Food Facts.
 * @param memberOrMembers - Optional single member, array of members, or `null`.
 * @param queryUsed - Search query string displayed in UI telemetry.
 * @returns `AlternativeSearchResult` with exclusion counts and top 6 ranked recommendations.
 */
// TOOL 5 Helper: Filter, Compare, and Rank Real Open Food Facts Alternative Candidates
export function evaluateAlternativeCandidates(
  sourceProduct: ProductData,
  candidates: ProductData[],
  memberOrMembers: FamilyMemberRecord | FamilyMemberRecord[] | null,
  queryUsed: string,
  options?: { relaxHealthComparison?: boolean; ignoreProfileFilters?: boolean }
): AlternativeSearchResult {
  const ignoreProfileFilters = Boolean(options?.ignoreProfileFilters);
  const relaxHealthComparison = Boolean(options?.relaxHealthComparison);
  const members = ignoreProfileFilters
    ? []
    : Array.isArray(memberOrMembers)
      ? memberOrMembers
      : memberOrMembers
        ? [memberOrMembers]
        : [];

  let excludedDueToConflict = 0;
  let excludedNotHealthier = 0;
  let flaggedIncompleteIngredients = 0;
  const fullGroupMatches: AlternativeRecommendation[] = [];
  const partialGroupMatches: AlternativeRecommendation[] = [];
  const seenBarcodes = new Set<string>();
  if (sourceProduct.barcode) seenBarcodes.add(sourceProduct.barcode);

  for (const candidate of candidates) {
    if (candidate.barcode && seenBarcodes.has(candidate.barcode)) continue;
    if (candidate.name.toLowerCase() === sourceProduct.name.toLowerCase()) continue;
    if (candidate.barcode) seenBarcodes.add(candidate.barcode);

    const hasIngredients = Boolean(candidate.ingredientsText && candidate.ingredientsText.trim().length > 0);
    const missingDataWarnings: string[] = [];

    if (!hasIngredients) {
      flaggedIncompleteIngredients++;
      missingDataWarnings.push(
        'Ingredient list unavailable in Open Food Facts — cannot verify absence of allergens or restricted ingredients.'
      );
    }

    let compatibilityNote = ignoreProfileFilters
      ? 'Not screened against the profile — check ingredients manually before purchase.'
      : 'No family profile selected; evaluated on general nutritional comparison.';
    let compatibleMemberCount = members.length;
    let conflictingMemberNames: string[] = [];

    if (members.length === 1) {
      const member = members[0];
      const check = checkFamilyCompatibilityDeterministic(candidate, member);
      if (check.conflicts.length > 0) {
        excludedDueToConflict++;
        continue; // Strictly exclude candidates with detected conflicts in single-member mode
      }
      if (!hasIngredients) {
        compatibilityNote = `Flagged for review: no conflicts detected in metadata for ${member.name}, but ingredient list is missing.`;
      } else {
        compatibilityNote = `No registered conflicts found in listed ingredients for ${member.name} (verify physical label before consumption).`;
      }
    } else if (members.length > 1) {
      const checks = members.map((m) => checkFamilyCompatibilityDeterministic(candidate, m));
      const conflicting = checks.filter((c) => c.conflicts.length > 0);
      compatibleMemberCount = members.length - conflicting.length;
      conflictingMemberNames = conflicting.map((c) => c.memberName);

      if (conflicting.length === 0) {
        compatibilityNote = hasIngredients
          ? `Safe for all ${members.length} selected members in listed ingredients (verify physical label).`
          : `No conflicts in metadata for all ${members.length} selected members, but ingredient list is missing.`;
      } else {
        compatibilityNote = `Partial match: compatible with ${compatibleMemberCount} of ${members.length} selected members. Conflicts with: ${conflictingMemberNames.join(', ')}.`;
      }
    }

    // Compare nutritional composition against source product
    // RULE: Only recommend candidates that are better than the source on at least one key metric:
    // (lower sugar, saturated fat or sodium, or higher protein or fiber)
    // and not worse on energy by a large margin. Drop the rest as not healthier.
    const srcN = sourceProduct.nutriments;
    const altN = candidate.nutriments;

    let isBetterOnKeyMetric = false;
    const reasons: string[] = [];
    let score = 50;

    // 1. Lower Sugar (at least 0.2g lower)
    if (altN.sugars !== null && srcN.sugars !== null) {
      if (altN.sugars < srcN.sugars - 0.2) {
        isBetterOnKeyMetric = true;
        const diff = Math.round((srcN.sugars - altN.sugars) * 10) / 10;
        score += Math.min(diff * 0.8, 12);
        reasons.push(`${diff}g less sugar per 100g than current item.`);
      }
    } else if (altN.sugars !== null && srcN.sugars === null && altN.sugars <= 5) {
      isBetterOnKeyMetric = true;
      reasons.push(`Low sugar content (${altN.sugars}g per 100g).`);
      score += 5;
    }

    // 2. Lower Saturated Fat (at least 0.2g lower)
    if (altN.saturatedFat !== null && srcN.saturatedFat !== null) {
      if (altN.saturatedFat < srcN.saturatedFat - 0.2) {
        isBetterOnKeyMetric = true;
        const diff = Math.round((srcN.saturatedFat - altN.saturatedFat) * 10) / 10;
        score += Math.min(diff * 1.5, 10);
        reasons.push(`${diff}g less saturated fat per 100g.`);
      }
    } else if (altN.saturatedFat !== null && srcN.saturatedFat === null && altN.saturatedFat <= 1.5) {
      isBetterOnKeyMetric = true;
      reasons.push(`Low saturated fat (${altN.saturatedFat}g per 100g).`);
      score += 5;
    }

    // 3. Lower Sodium (at least 0.03g lower)
    if (altN.sodium !== null && srcN.sodium !== null) {
      if (altN.sodium < srcN.sodium - 0.03) {
        isBetterOnKeyMetric = true;
        const diff = Math.round((srcN.sodium - altN.sodium) * 100) / 100;
        score += Math.min(diff * 15, 8);
        reasons.push(`Lower sodium (${altN.sodium}g vs ${srcN.sodium}g per 100g).`);
      }
    } else if (altN.sodium !== null && srcN.sodium === null && altN.sodium <= 0.3) {
      isBetterOnKeyMetric = true;
      reasons.push(`Low sodium (${altN.sodium}g per 100g).`);
      score += 5;
    }

    // 4. Higher Protein (at least 0.3g higher)
    if (altN.protein !== null && srcN.protein !== null) {
      if (altN.protein > srcN.protein + 0.3) {
        isBetterOnKeyMetric = true;
        const diff = Math.round((altN.protein - srcN.protein) * 10) / 10;
        score += Math.min(diff * 1.2, 8);
        reasons.push(`${diff}g more protein per 100g.`);
      }
    } else if (altN.protein !== null && srcN.protein === null && altN.protein >= 8) {
      isBetterOnKeyMetric = true;
      reasons.push(`High protein source (${altN.protein}g per 100g).`);
      score += 5;
    }

    // 5. Higher Fiber (at least 0.3g higher)
    if (altN.fiber !== null && srcN.fiber !== null) {
      if (altN.fiber > srcN.fiber + 0.3) {
        isBetterOnKeyMetric = true;
        const diff = Math.round((altN.fiber - srcN.fiber) * 10) / 10;
        score += Math.min(diff * 1.5, 8);
        reasons.push(`${diff}g more dietary fiber per 100g.`);
      }
    } else if (altN.fiber !== null && srcN.fiber === null && altN.fiber >= 3) {
      isBetterOnKeyMetric = true;
      reasons.push(`Source of dietary fiber (${altN.fiber}g per 100g).`);
      score += 5;
    }

    // Check: Not worse on energy by a large margin (e.g. alt > src * 1.25 AND alt > src + 100 kcal)
    let isExcessiveEnergy = false;
    if (altN.energyKcal !== null && srcN.energyKcal !== null) {
      if (altN.energyKcal > srcN.energyKcal * 1.25 && altN.energyKcal > srcN.energyKcal + 100) {
        isExcessiveEnergy = true;
      } else if (altN.energyKcal < srcN.energyKcal) {
        score += 4;
      }
    }

    // If not better on any key metric, or worse on energy by a large margin: drop as not healthier (unless relaxed)
    if (!isBetterOnKeyMetric || isExcessiveEnergy) {
      if (!relaxHealthComparison) {
        excludedNotHealthier++;
        continue;
      }
      reasons.push('Health comparison relaxed — check nutrition panel.');
    }

    // Strongly prefer candidates WITH listed ingredients over those missing ingredients
    if (hasIngredients) {
      score += 20;
      reasons.push('Includes verified ingredient listing for screening.');
    } else {
      score -= 20;
    }

    // Nutri-Score bonus when available
    if (candidate.nutriScore) {
      const gradeMap: Record<string, number> = { A: 12, B: 8, C: 3, D: -3, E: -6 };
      score += gradeMap[candidate.nutriScore] ?? 0;
      if (candidate.nutriScore === 'A' || candidate.nutriScore === 'B') {
        reasons.push(`Nutri-Score ${candidate.nutriScore} rating in Open Food Facts.`);
      }
    }

    if (altN.energyKcal === null && altN.sugars === null && altN.fat === null) {
      missingDataWarnings.push('Nutritional values are unavailable in Open Food Facts.');
      score -= 10;
    }

    const rec: AlternativeRecommendation = {
      barcode: candidate.barcode,
      name: candidate.name,
      brand: candidate.brand,
      category: candidate.category,
      imageUrl: candidate.imageUrl,
      nutriScore: candidate.nutriScore,
      ingredientsText: candidate.ingredientsText,
      ingredientsAvailable: hasIngredients,
      nutriments: candidate.nutriments,
      rankScore: Math.round(Math.max(0, Math.min(100, score))),
      reasons,
      missingDataWarnings,
      compatibilityNote,
      ...(members.length > 0
        ? {
            compatibleMemberCount,
            totalMembersChecked: members.length,
            conflictingMemberNames,
          }
        : {}),
      offUrl: candidate.offUrl,
    };

    if (members.length > 1 && conflictingMemberNames.length > 0) {
      partialGroupMatches.push(rec);
    } else {
      fullGroupMatches.push(rec);
    }
  }

  let hasFullGroupMatch = true;
  let chosenRecommendations: AlternativeRecommendation[];

  if (members.length > 1 && fullGroupMatches.length === 0 && partialGroupMatches.length > 0) {
    // No candidate is safe for every selected member: return best partial matches ranked by compatibleMemberCount.
    hasFullGroupMatch = false;
    chosenRecommendations = partialGroupMatches;
  } else {
    if (members.length > 1) {
      excludedDueToConflict += partialGroupMatches.length;
    }
    chosenRecommendations = fullGroupMatches;
  }

  // Sort: compatible member count descending, verified ingredients first, then highest rankScore
  chosenRecommendations.sort((a, b) => {
    const aCompat = a.compatibleMemberCount ?? 0;
    const bCompat = b.compatibleMemberCount ?? 0;
    if (aCompat !== bCompat) {
      return bCompat - aCompat;
    }
    if (a.ingredientsAvailable !== b.ingredientsAvailable) {
      return a.ingredientsAvailable ? -1 : 1;
    }
    return b.rankScore - a.rankScore;
  });

  return {
    queryUsed,
    candidatesEvaluated: candidates.length,
    excludedDueToConflict,
    excludedNotHealthier,
    flaggedIncompleteIngredients,
    hasFullGroupMatch,
    selectedMemberCount: members.length,
    healthComparisonRelaxed: relaxHealthComparison,
    profileScreeningSkipped: ignoreProfileFilters,
    recommendations: chosenRecommendations.slice(0, 6),
    safetyDisclaimer:
      'Alternatives are retrieved live from Open Food Facts and filtered using available ingredient listings. Absence of an allergen in Open Food Facts data does NOT guarantee a product is allergen-free. Always inspect physical packaging before purchase.',
  };
}

/**
 * Generates concise Open Food Facts search keywords for finding alternatives.
 * Uses cleaned product tokens (dropping packaging/preparation stop words) for manual, IFCT,
 * or prepared-dish items, and prefers the product category for packaged barcode items.
 *
 * @param product - Base product to find alternatives for.
 * @returns Short search query string (up to 2–3 keywords).
 */
export function deriveAlternativeSearchTerms(product: ProductData): string {
  const stopWords = new Set([
    'with', 'and', 'the', 'for', 'original', 'classic', 'pack', 'family', 'size',
    'fresh', 'raw', 'edible', 'portion', 'cooked', 'boiled', 'fried', 'steamed', 'portion'
  ]);

  // For products with source 'ifct_2017' or 'manual_entry', use the cleaned product name
  // (e.g. "rice", "oats") instead of the IFCT food group / broad category
  if (product.source === 'ifct_2017' || product.source === 'manual_entry' || product.source === 'prepared_dish_db') {
    const cleanTokens = product.name
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stopWords.has(w));
    if (cleanTokens.length > 0) {
      return cleanTokens.slice(0, 2).join(' ');
    }
    return product.name.slice(0, 30).trim();
  }

  // Prefer clean category keywords, falling back to product name tokens
  if (product.category) {
    const cleanCat = product.category
      .replace(/^en:/i, '')
      .replace(/[^\w\s-]/g, ' ')
      .trim();
    if (cleanCat.length >= 3 && cleanCat.length <= 45) {
      return cleanCat;
    }
  }

  const tokens = product.name
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return tokens.slice(0, 3).join(' ') || product.name.slice(0, 30);
}

/**
 * Deterministic fallback handler for manual analysis with raw entry text.
 * Accepts and safely ignores or passes through rawEntryText.
 */
/**
 * Preserves optional raw natural-language entry text on deterministic fallback results.
 *
 * @param rawEntryText - Original free-text phrase entered by the user.
 * @returns Object wrapping the normalized `rawEntryText` or `null`.
 */
export function handleRawEntryTextFallback(rawEntryText?: string | null): { rawEntryText?: string | null } {
  return { rawEntryText: rawEntryText || null };
}
