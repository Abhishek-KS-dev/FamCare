/**
 * Manual Food Entry screen supporting a 2-step Guided form (with IFCT 2017, Indian dishes,
 * and Open Food Facts live search suggestions, common templates, and recent manual items)
 * plus a Quick Text natural-language entry mode. Connects to `api.searchIFCT`,
 * `api.searchProducts`, `api.listPurchases`, and `api.analyzeWithAgent`.
 */
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit2,
  Info,
  Loader2,
  Search,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  api,
  type AgentAnalysisReport,
  type FamilyMemberRecord,
  type IFCTSearchResult,
  type ProductData,
  type PurchaseRecord,
} from '../services/api.ts';

interface ManualEntrySectionProps {
  selectedMember: FamilyMemberRecord | null;
  onAnalysisComplete: (report: AgentAnalysisReport) => void;
}

const UNPACKAGED_CATEGORIES = [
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
] as const;

type UnpackagedCategory = (typeof UNPACKAGED_CATEGORIES)[number];

const ALLOWED_UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'bunch', 'bag'] as const;
type UnitType = (typeof ALLOWED_UNITS)[number];

interface TemplateItem {
  name: string;
  category: UnpackagedCategory;
  defaultAmount: string;
  defaultUnit: UnitType;
  ingredients?: string;
}

const TEMPLATES: TemplateItem[] = [
  { name: 'White Rice', category: 'Grains & Rice', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Basmati Rice', category: 'Grains & Rice', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Brown Rice', category: 'Grains & Rice', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Rolled Oats', category: 'Grains & Rice', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Fresh Spinach', category: 'Vegetables', defaultAmount: '1', defaultUnit: 'bunch' },
  { name: 'Broccoli', category: 'Vegetables', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Carrots', category: 'Vegetables', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Tomatoes', category: 'Vegetables', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Yellow Onions', category: 'Vegetables', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Potatoes', category: 'Vegetables', defaultAmount: '2', defaultUnit: 'kg' },
  { name: 'Fresh Green Apples', category: 'Fruits', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Bananas', category: 'Fruits', defaultAmount: '1', defaultUnit: 'bunch' },
  { name: 'Oranges', category: 'Fruits', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Fresh Chicken Breast', category: 'Meat & Poultry', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Ground Beef', category: 'Meat & Poultry', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Atlantic Salmon Fillet', category: 'Fish & Seafood', defaultAmount: '400', defaultUnit: 'g' },
  { name: 'White Shrimp', category: 'Fish & Seafood', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Whole Milk', category: 'Dairy & Eggs', defaultAmount: '1', defaultUnit: 'L' },
  { name: 'Eggs (Dozen)', category: 'Dairy & Eggs', defaultAmount: '12', defaultUnit: 'pcs' },
  { name: 'Refined White Sugar', category: 'Sugar & Sweeteners', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Raw Honey', category: 'Sugar & Sweeteners', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Red Lentils', category: 'Legumes & Pulses', defaultAmount: '1', defaultUnit: 'kg' },
  { name: 'Chickpeas', category: 'Legumes & Pulses', defaultAmount: '500', defaultUnit: 'g' },
  { name: 'Raw Almonds', category: 'Nuts & Seeds', defaultAmount: '250', defaultUnit: 'g' },
  { name: 'Walnuts', category: 'Nuts & Seeds', defaultAmount: '250', defaultUnit: 'g' },
  { name: 'Fresh Cilantro / Coriander', category: 'Herbs & Spices', defaultAmount: '1', defaultUnit: 'bunch' },
  { name: 'Fresh Basil', category: 'Herbs & Spices', defaultAmount: '1', defaultUnit: 'bunch' },
  { name: 'Homemade Vegetable Soup', category: 'Other Unpackaged Food', defaultAmount: '500', defaultUnit: 'ml' },
];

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
function inferCategoryFromName(name: string): UnpackagedCategory {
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

/**
 * Capitalizes the first letter of every word in a food name string.
 *
 * @param str - Raw food name string.
 * @returns Title-cased string.
 */
function capitalizeWords(str: string): string {
  return str.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Manual Food Entry section allowing users to log unpackaged foods via Guided 2-step entry,
 * Quick natural-language entry, recent purchases, or common templates. Depends on `api.searchIFCT`,
 * `api.searchProducts`, `api.listPurchases`, `api.analyzeWithAgent`, and `selectedMember` state from `App.tsx`.
 *
 * @param props - Active `selectedMember` and `onAnalysisComplete` callback.
 * @returns JSX element for Manual Food Entry.
 */
export function ManualEntrySection({ selectedMember, onAnalysisComplete }: ManualEntrySectionProps) {
  // Tab: 'guided' | 'quick'
  const [activeTab, setActiveTab] = useState<'guided' | 'quick'>('guided');

  // Step 1: Basic Information
  const [name, setName] = useState('');
  const [category, setCategory] = useState<UnpackagedCategory>('Vegetables');
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState<UnitType>('kg');

  // Suggestions state
  const [ifctSuggestions, setIfctSuggestions] = useState<IFCTSearchResult[]>([]);
  const [suggestions, setSuggestions] = useState<ProductData[]>([]);
  const [searchingSuggestions, setSearchingSuggestions] = useState(false);
  const [showSuggestionsDropdown, setShowSuggestionsDropdown] = useState(false);
  const [preFillNote, setPreFillNote] = useState<string | null>(null);

  // Step 2: Nutrition facts (optional)
  const [step2Open, setStep2Open] = useState(false);
  const [ingredientsText, setIngredientsText] = useState('');
  const [energyKcal, setEnergyKcal] = useState('');
  const [carbohydrates, setCarbohydrates] = useState('');
  const [sugars, setSugars] = useState('');
  const [protein, setProtein] = useState('');
  const [fat, setFat] = useState('');
  const [saturatedFat, setSaturatedFat] = useState('');
  const [sodium, setSodium] = useState('');
  const [fiber, setFiber] = useState('');

  // Quick Text state
  const [quickText, setQuickText] = useState('');
  const [pendingQuickConfirmation, setPendingQuickConfirmation] = useState<{
    understoodText: string;
    product: Partial<ProductData>;
    report?: AgentAnalysisReport;
  } | null>(null);

  // Recent Items
  const [recentPurchases, setRecentPurchases] = useState<PurchaseRecord[]>([]);

  // Common Templates state
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<string>('All');

  // UI state
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suggestionsBoxRef = useRef<HTMLDivElement | null>(null);

  // Load Recent Purchases (filtered to manual_entry, capped at 5)
  useEffect(() => {
    let isMounted = true;
    api
      .listPurchases()
      .then((res) => {
        if (!isMounted) return;
        const manualItems = (res.purchases || [])
          .filter((p) => p.source === 'manual_entry')
          .slice(0, 5);
        setRecentPurchases(manualItems);
      })
      .catch(() => {
        // Silently ignore purchase fetch errors for manual entry widget
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Close suggestions when clicked outside
  useEffect(() => {
    /**
     * Hides the search suggestions dropdown when the user clicks outside `suggestionsBoxRef`.
     *
     * @param e - Document mousedown event.
     * @returns Nothing.
     */
    function handleClickOutside(e: MouseEvent) {
      if (suggestionsBoxRef.current && !suggestionsBoxRef.current.contains(e.target as Node)) {
        setShowSuggestionsDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /**
   * Updates the food name input, clears any prior pre-fill banner, and debounces (300 ms)
   * parallel searches against IFCT/Indian dishes (`api.searchIFCT`) and Open Food Facts (`api.searchProducts`).
   *
   * @param val - Current food name string typed by the user.
   * @returns Nothing.
   */
  // Search IFCT and Open Food Facts suggestions as user types
  const handleNameChange = (val: string) => {
    setName(val);
    setPreFillNote(null);
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }
    const query = val.trim();
    if (query.length < 2) {
      setIfctSuggestions([]);
      setSuggestions([]);
      setShowSuggestionsDropdown(false);
      return;
    }
    searchDebounceRef.current = setTimeout(async () => {
      setSearchingSuggestions(true);
      try {
        const [ifctRes, offRes] = await Promise.allSettled([
          api.searchIFCT(query),
          api.searchProducts(query),
        ]);
        const ifctItems = ifctRes.status === 'fulfilled' ? ifctRes.value.results || [] : [];
        const offItems = offRes.status === 'fulfilled' ? (offRes.value.products || []).slice(0, 5) : [];
        setIfctSuggestions(ifctItems);
        setSuggestions(offItems);
        setShowSuggestionsDropdown(ifctItems.length > 0 || offItems.length > 0);
      } catch {
        setIfctSuggestions([]);
        setSuggestions([]);
      } finally {
        setSearchingSuggestions(false);
      }
    }, 300);
  };

  /**
   * Populates the Guided form with an IFCT 2017 or prepared Indian dish match's name,
   * category, and editable per-100g nutrition fields, adding a dataset-specific accuracy notice.
   *
   * @param res - Selected `IFCTSearchResult` item from the suggestion dropdown.
   * @returns Nothing.
   */
  // Pre-fill from IFCT / Indian Dishes suggestion
  const handleSelectIFCTSuggestion = (res: IFCTSearchResult) => {
    const item = res.item;
    setName(item.name);
    if (item.group && UNPACKAGED_CATEGORIES.includes(item.group as UnpackagedCategory)) {
      setCategory(item.group as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(item.name));
    }

    // Pre-fill nutrients from item (keeps them editable)
    setEnergyKcal(item.per100g.energyKcal !== null ? String(item.per100g.energyKcal) : '');
    setCarbohydrates(item.per100g.carbohydrates !== null ? String(item.per100g.carbohydrates) : '');
    setSugars(item.per100g.sugars !== null ? String(item.per100g.sugars) : '');
    setProtein(item.per100g.protein !== null ? String(item.per100g.protein) : '');
    setFat(item.per100g.fat !== null ? String(item.per100g.fat) : '');
    setSaturatedFat(item.per100g.saturatedFat !== null ? String(item.per100g.saturatedFat) : '');
    setSodium(item.per100g.sodium !== null ? String(item.per100g.sodium) : '');
    setFiber(item.per100g.fiber !== null ? String(item.per100g.fiber) : '');
    setIngredientsText(item.name);

    if (item.dataset === 'ifct_2017') {
      setPreFillNote('IFCT 2017, raw, per 100 g edible portion');
    } else {
      let note = 'Approximate values for a prepared dish. The serving basis of this dataset is not verified, so please check them before analyzing.';
      if (item.reliability === 'low') {
        note += ' These values were flagged as unreliable.';
      }
      setPreFillNote(note);
    }
    setShowSuggestionsDropdown(false);
  };

  /**
   * Populates the Guided form with values from a similar Open Food Facts product suggestion
   * while keeping all fields editable and warning that values are unverified for the user's item.
   *
   * @param p - Selected `ProductData` suggestion from Open Food Facts.
   * @returns Nothing.
   */
  // Pre-fill from OFF suggestion
  const handleSelectSuggestion = (p: ProductData) => {
    setName(p.name);
    // Find best category or infer
    if (p.category && UNPACKAGED_CATEGORIES.includes(p.category as UnpackagedCategory)) {
      setCategory(p.category as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(p.name));
    }

    // Pre-fill nutrients from product
    setEnergyKcal(p.nutriments.energyKcal !== null ? String(p.nutriments.energyKcal) : '');
    setCarbohydrates(p.nutriments.carbohydrates !== null ? String(p.nutriments.carbohydrates) : '');
    setSugars(p.nutriments.sugars !== null ? String(p.nutriments.sugars) : '');
    setProtein(p.nutriments.protein !== null ? String(p.nutriments.protein) : '');
    setFat(p.nutriments.fat !== null ? String(p.nutriments.fat) : '');
    setSaturatedFat(p.nutriments.saturatedFat !== null ? String(p.nutriments.saturatedFat) : '');
    setSodium(p.nutriments.sodium !== null ? String(p.nutriments.sodium) : '');
    setFiber(p.nutriments.fiber !== null ? String(p.nutriments.fiber) : '');
    if (p.ingredientsText) {
      setIngredientsText(p.ingredientsText);
    }

    setPreFillNote('Values pre-filled from a similar Open Food Facts product — not verified for your item.');
    setShowSuggestionsDropdown(false);
  };

  /**
   * Converts a nutrition text field value into a non-negative finite number or `null`.
   *
   * @param v - Input string from an optional Step 2 nutrition field.
   * @returns Parsed non-negative number, or `null` when left empty/invalid.
   */
  const toOptNum = (v: string): number | null => {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  /**
   * Sends a `manual_analysis` request to `api.analyzeWithAgent` with all entered/pre-filled
   * nutrition fields and optional `rawEntryText` for backend interpretation/fallback.
   *
   * @param foodName - Name of the food item.
   * @param cat - Selected food category.
   * @param quantityStr - Combined amount + unit string (e.g. `"1 kg"`).
   * @param ingText - Ingredient or recipe text.
   * @param rawEntryText - Optional raw Quick Text phrase for backend AI extraction.
   * @returns Promise resolving to the returned `AgentAnalysisReport`.
   */
  // Trigger analysis execution
  const executeAnalysis = async (
    foodName: string,
    cat: string,
    quantityStr: string,
    ingText: string,
    rawEntryText?: string | null
  ) => {
    setError(null);
    setAnalyzing(true);
    try {
      const { report } = await api.analyzeWithAgent({
        taskType: 'manual_analysis',
        familyMemberId: selectedMember?.id ?? null,
        requestAlternatives: false,
        rawEntryText: rawEntryText || null,
        product: {
          name: foodName.trim(),
          brand: null,
          category: cat,
          quantity: quantityStr.trim() || null,
          ingredientsText: ingText.trim() || foodName.trim(),
          nutriments: {
            energyKcal: toOptNum(energyKcal),
            carbohydrates: toOptNum(carbohydrates),
            sugars: toOptNum(sugars),
            protein: toOptNum(protein),
            fat: toOptNum(fat),
            saturatedFat: toOptNum(saturatedFat),
            sodium: toOptNum(sodium),
            salt: null,
            fiber: toOptNum(fiber),
          },
          source: 'manual_entry',
        },
      });
      return report;
    } finally {
      setAnalyzing(false);
    }
  };

  /**
   * Validates and submits the Guided 2-step form, forwarding the resulting analysis report to `App.tsx`.
   *
   * @param e - Form submission event.
   * @returns Promise resolving after analysis completes or an error is shown.
   */
  // Guided Form Submission
  const handleGuidedSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a food item name.');
      return;
    }
    try {
      const quantityStr = `${amount.trim()} ${unit}`.trim();
      const report = await executeAnalysis(name, category, quantityStr, ingredientsText);
      onAnalysisComplete(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze manual entry.');
    }
  };

  /**
   * Handles Quick Text submission: first tries client regex parsing + IFCT lookup (score <= 0.4)
   * to show a confirmation step; if regex fails, sends `rawEntryText` to the backend agent to interpret.
   *
   * @param e - Form submission event.
   * @returns Promise resolving after confirmation data is prepared or an error is displayed.
   */
  // Quick Text Submission
  const handleQuickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const text = quickText.trim();
    if (!text) {
      setError('Please enter what you bought (e.g. "2 kg basmati rice").');
      return;
    }

    // Step 7a: Client-side regex pre-parse
    const parsed = parseNaturalLanguageInput(text);
    if (parsed.success) {
      const inferredCat = inferCategoryFromName(parsed.name);
      const quantityStr = `${parsed.quantityValue} ${parsed.unit}`.trim();

      // Look up IFCT 2017 nutrition facts for parsed food name
      let attachedNutriments = undefined;
      let resolvedSource: 'manual_entry' | 'ifct_2017' = 'manual_entry';
      try {
        const ifctRes = await api.searchIFCT(parsed.name);
        if (ifctRes.results && ifctRes.results.length > 0) {
          const topMatch = ifctRes.results[0];
          // Only auto-attach when top match is from ifct_2017 and reasonably strong (score <= 0.4)
          if (topMatch.item.dataset === 'ifct_2017' && topMatch.score <= 0.4) {
            attachedNutriments = topMatch.product.nutriments;
            resolvedSource = 'ifct_2017';
          }
        }
      } catch {
        // Silently continue without failing quick mode confirmation
      }

      // Show confirmation step: "We understood: 2 kg basmati rice (Grains & Rice). Correct?"
      setPendingQuickConfirmation({
        understoodText: `${quantityStr} ${parsed.name} (${inferredCat})`,
        product: {
          name: parsed.name,
          category: inferredCat,
          quantity: quantityStr,
          ingredientsText: parsed.name,
          source: resolvedSource,
          ...(attachedNutriments ? { nutriments: attachedNutriments } : {}),
        },
      });
      return;
    }

    // Step 7b: Ambiguous portion or phrasing -> send to backend as manual_analysis with rawEntryText
    setAnalyzing(true);
    try {
      const placeholderName = text.slice(0, 100);
      const inferredCat = inferCategoryFromName(text);
      const { report } = await api.analyzeWithAgent({
        taskType: 'manual_analysis',
        familyMemberId: selectedMember?.id ?? null,
        requestAlternatives: false,
        rawEntryText: text,
        product: {
          name: placeholderName,
          category: inferredCat,
          source: 'manual_entry',
          ingredientsText: text,
        },
      });

      // If backend was deterministic fallback and couldn't parse
      if (report.orchestrationMode === 'deterministic_fallback' && (!report.product || !report.product.name)) {
        setError('Could not interpret text automatically. Please switch to Guided mode to enter details.');
        return;
      }

      const finalProduct: Partial<ProductData> = report.product || {
        name: placeholderName,
        category: inferredCat,
        quantity: null,
        source: 'manual_entry' as const,
      };

      const displayQty = finalProduct.quantity ? `${finalProduct.quantity} ` : '';
      setPendingQuickConfirmation({
        understoodText: `${displayQty}${finalProduct.name || placeholderName} (${finalProduct.category || inferredCat})`,
        product: finalProduct,
        report,
      });
    } catch (err) {
      // Step 7c: If Gemini is unavailable and text didn't regex parse, show clear error
      setError('Unable to parse your text with AI. Please switch to Guided mode.');
    } finally {
      setAnalyzing(false);
    }
  };

  /**
   * Proceeds with analysis once the user confirms the interpreted Quick Text entry.
   *
   * @returns Promise resolving after navigating to the completed `AgentAnalysisReport`.
   */
  // Confirm Quick Text result
  const handleConfirmQuick = async () => {
    if (!pendingQuickConfirmation) return;
    try {
      if (pendingQuickConfirmation.report) {
        onAnalysisComplete(pendingQuickConfirmation.report);
      } else {
        const p = pendingQuickConfirmation.product;
        const report = await executeAnalysis(
          p.name || 'Food Item',
          p.category || 'Other Unpackaged Food',
          p.quantity || '',
          p.ingredientsText || p.name || 'Food Item',
          quickText
        );
        onAnalysisComplete(report);
      }
      setPendingQuickConfirmation(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed upon confirmation.');
    }
  };

  /**
   * Transfers the interpreted Quick Text item (including any IFCT-matched nutriments) into
   * the Guided form so the user can inspect or adjust values before submitting.
   *
   * @returns Nothing.
   */
  // Switch to Guided mode with fields pre-filled from quick text
  const handleEditQuick = () => {
    if (!pendingQuickConfirmation) return;
    const p = pendingQuickConfirmation.product;
    setName(p.name || '');
    if (p.category && UNPACKAGED_CATEGORIES.includes(p.category as UnpackagedCategory)) {
      setCategory(p.category as UnpackagedCategory);
    }
    if (p.quantity) {
      const match = p.quantity.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/);
      if (match) {
        setAmount(match[1]);
        const matchedUnit = match[2]?.toLowerCase();
        if (matchedUnit && ALLOWED_UNITS.includes(matchedUnit as UnitType)) {
          setUnit(matchedUnit as UnitType);
        }
      }
    }
    if (p.nutriments) {
      setEnergyKcal(p.nutriments.energyKcal !== null && p.nutriments.energyKcal !== undefined ? String(p.nutriments.energyKcal) : '');
      setCarbohydrates(p.nutriments.carbohydrates !== null && p.nutriments.carbohydrates !== undefined ? String(p.nutriments.carbohydrates) : '');
      setSugars(p.nutriments.sugars !== null && p.nutriments.sugars !== undefined ? String(p.nutriments.sugars) : '');
      setProtein(p.nutriments.protein !== null && p.nutriments.protein !== undefined ? String(p.nutriments.protein) : '');
      setFat(p.nutriments.fat !== null && p.nutriments.fat !== undefined ? String(p.nutriments.fat) : '');
      setSaturatedFat(p.nutriments.saturatedFat !== null && p.nutriments.saturatedFat !== undefined ? String(p.nutriments.saturatedFat) : '');
      setSodium(p.nutriments.sodium !== null && p.nutriments.sodium !== undefined ? String(p.nutriments.sodium) : '');
      setFiber(p.nutriments.fiber !== null && p.nutriments.fiber !== undefined ? String(p.nutriments.fiber) : '');
      if (p.source === 'ifct_2017') {
        setPreFillNote('IFCT 2017, raw, per 100 g edible portion');
        setStep2Open(true);
      }
    }
    setPendingQuickConfirmation(null);
    setActiveTab('guided');
  };

  // Common templates filter
  const filteredTemplates = useMemo(() => {
    return TEMPLATES.filter((t) => {
      const matchSearch =
        templateSearch.trim() === '' ||
        t.name.toLowerCase().includes(templateSearch.toLowerCase()) ||
        t.category.toLowerCase().includes(templateSearch.toLowerCase());
      const matchCategory =
        templateCategoryFilter === 'All' || t.category === templateCategoryFilter;
      return matchSearch && matchCategory;
    });
  }, [templateSearch, templateCategoryFilter]);

  /**
   * Fills only name, category, default quantity, and ingredients from a Common Unpackaged Item
   * template—deliberately leaving nutrition fields blank to avoid inventing unverified numbers.
   *
   * @param template - Clicked preset item from `TEMPLATES`.
   * @returns Nothing.
   */
  // Click on Template item: HARD RULE - NEVER PRE-FILL NUTRITION VALUES
  const handleSelectTemplate = (template: TemplateItem) => {
    setName(template.name);
    setCategory(template.category);
    setAmount(template.defaultAmount);
    setUnit(template.defaultUnit);
    setIngredientsText(template.ingredients || template.name);
    // Nutrition fields stay untouched / empty
    setPreFillNote(null);
    if (activeTab !== 'guided') {
      setActiveTab('guided');
    }
  };

  /**
   * Re-fills name, inferred category, and quantity from a recent manual purchase record
   * while leaving nutrition fields blank.
   *
   * @param item - Previously saved `PurchaseRecord` from `recentPurchases`.
   * @returns Nothing.
   */
  // Click on Recent item: HARD RULE - NEVER PRE-FILL NUTRITION VALUES
  const handleSelectRecent = (item: PurchaseRecord) => {
    setName(item.productName);
    if (item.category && UNPACKAGED_CATEGORIES.includes(item.category as UnpackagedCategory)) {
      setCategory(item.category as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(item.productName));
    }
    setAmount(String(item.quantity || '1'));
    setIngredientsText(item.productName);
    setPreFillNote(null);
    if (activeTab !== 'guided') {
      setActiveTab('guided');
    }
  };

  const showIngredientsInput = category === 'Other Unpackaged Food' || step2Open;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
          Product Identification · Unpackaged Foods
        </p>
        <h1 className="section-title">Manual Food Entry</h1>
        <p className="mt-1 text-sm text-[var(--color-surface-600)] max-w-2xl">
          Enter fresh or unpackaged items such as rice, vegetables, fruits, meat, or bulk staples.
          Missing nutrients are always reported as unavailable rather than invented.
        </p>
      </div>

      {/* Frequently Added Items (Recent Purchases) */}
      {recentPurchases.length > 0 && (
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-2.5">
            <Clock className="w-4 h-4 text-[var(--color-primary-700)]" />
            <span className="text-xs font-semibold text-[var(--color-surface-900)]">Recently Added Items</span>
            <span className="text-[11px] text-[var(--color-surface-500)]">(tap to re-fill)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentPurchases.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRecent(item)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--color-surface-50)] hover:bg-[var(--color-primary-50)] text-[var(--color-surface-800)] border border-[var(--color-surface-200)] hover:border-[var(--color-primary-200)] text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                <span>{item.productName}</span>
                <span className="text-[10px] text-[var(--color-surface-500)]">
                  ({item.quantity} · {item.category})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Segmented Control: Guided vs Quick Text */}
      <div
        role="tablist"
        aria-label="Manual food entry mode"
        className="inline-flex p-1 bg-[var(--color-surface-100)] border border-[var(--color-surface-200)] rounded-xl gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'guided'}
          onClick={() => {
            setActiveTab('guided');
            setPendingQuickConfirmation(null);
          }}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer ${
            activeTab === 'guided'
              ? 'bg-white text-[var(--color-primary-800)] shadow-xs'
              : 'text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)]'
          }`}
        >
          Guided (2-step form)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'quick'}
          onClick={() => {
            setActiveTab('quick');
            setError(null);
          }}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'quick'
              ? 'bg-white text-[var(--color-primary-800)] shadow-xs'
              : 'text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Quick text</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Entry Panel */}
        <div className="lg:col-span-8 space-y-4">
          {activeTab === 'quick' ? (
            /* Quick Text Form */
            <div className="card p-6 space-y-4">
              <div>
                <label htmlFor="quick-entry-textarea" className="block text-xs font-semibold text-[var(--color-surface-800)] mb-1">
                  Natural Language Food Entry
                </label>
                <p className="text-xs text-[var(--color-surface-500)] mb-3">
                  Type what you bought naturally (for example: &ldquo;2 kg basmati rice&rdquo;, &ldquo;500g spinach&rdquo;, or &ldquo;a handful of almonds&rdquo;).
                </p>
                <form onSubmit={(e) => void handleQuickSubmit(e)} className="space-y-4">
                  <textarea
                    id="quick-entry-textarea"
                    rows={3}
                    value={quickText}
                    onChange={(e) => {
                      setQuickText(e.target.value);
                      setPendingQuickConfirmation(null);
                      setError(null);
                    }}
                    placeholder='e.g. "2 kg basmati rice" or "a bunch of fresh spinach" or "a handful of almonds"'
                    className="input"
                  />

                  {error && (
                    <div role="alert" className="p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {!pendingQuickConfirmation && (
                    <button
                      type="submit"
                      disabled={analyzing || !quickText.trim()}
                      className="btn-primary"
                    >
                      {analyzing ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Interpreting Entry...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>Parse & Analyze</span>
                        </>
                      )}
                    </button>
                  )}
                </form>

                {/* Natural Language Confirmation Step */}
                {pendingQuickConfirmation && (
                  <div className="mt-4 p-4 rounded-xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] space-y-3">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-[var(--color-success-700)] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm text-[var(--color-success-700)]">
                          We understood:{' '}
                          <span className="font-bold text-[var(--color-surface-900)]">
                            {pendingQuickConfirmation.understoodText}
                          </span>
                          . Correct?
                        </p>
                        <p className="text-xs text-[var(--color-success-700)] mt-0.5">
                          Confirm to proceed with nutrition intelligence or edit details in Guided mode.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleConfirmQuick()}
                        disabled={analyzing}
                        className="btn-primary text-xs py-2 px-4"
                      >
                        {analyzing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Confirm</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleEditQuick}
                        className="btn-secondary text-xs py-2 px-3.5"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Guided 2-Step Form */
            <form
              onSubmit={(e) => void handleGuidedSubmit(e)}
              className="card p-6 space-y-6"
            >
              {/* Step 1: What did you buy? */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
                    Step 1: What did you buy?
                  </h2>
                  <span className="badge badge-primary">Required</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  {/* Food Name with search suggestions */}
                  <div className="sm:col-span-12 relative" ref={suggestionsBoxRef}>
                    <label htmlFor="manual-food-name" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                      Food Name *
                    </label>
                    <div className="relative">
                      <input
                        id="manual-food-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => handleNameChange(e.target.value)}
                        onFocus={() => {
                          if (ifctSuggestions.length > 0 || suggestions.length > 0) setShowSuggestionsDropdown(true);
                        }}
                        placeholder="e.g. Basmati Rice, Fresh Spinach, Okra"
                        className="input pr-9"
                      />
                      {searchingSuggestions && (
                        <Loader2 className="w-4 h-4 text-[var(--color-primary-600)] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--color-surface-500)]">
                      Type at least 2 characters to search raw IFCT 2017 staples, Indian dishes, or Open Food Facts.
                    </p>

                    {/* Suggestions Dropdown: IFCT matches first, then Open Food Facts */}
                    {showSuggestionsDropdown && (ifctSuggestions.length > 0 || suggestions.length > 0) && (
                      <div className="absolute z-20 left-0 right-0 mt-1.5 bg-white border border-[var(--color-surface-200)] rounded-2xl shadow-dropdown overflow-hidden divide-y divide-[var(--color-surface-100)] max-h-80 overflow-y-auto dropdown-enter">
                        <div className="px-3.5 py-2 bg-[var(--color-surface-50)] text-[11px] font-semibold text-[var(--color-surface-600)] flex justify-between items-center sticky top-0 z-10 border-b border-[var(--color-surface-200)]">
                          <span>Food Database Suggestions</span>
                          <button
                            type="button"
                            onClick={() => setShowSuggestionsDropdown(false)}
                            aria-label="Close suggestions"
                            className="p-1 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] rounded-md cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* 1. IFCT Matches (raw ingredients) */}
                        {ifctSuggestions.filter((r) => r.item.dataset === 'ifct_2017').length > 0 && (
                          <div>
                            <div className="px-3.5 py-1.5 bg-[var(--color-success-50)] text-[10px] font-bold text-[var(--color-success-700)] uppercase tracking-wider">
                              IFCT 2017 (Raw Staples)
                            </div>
                            {ifctSuggestions
                              .filter((r) => r.item.dataset === 'ifct_2017')
                              .map((res) => (
                                <button
                                  key={res.item.id}
                                  type="button"
                                  onClick={() => handleSelectIFCTSuggestion(res)}
                                  className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--color-primary-50)] transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="w-7 h-7 rounded-lg bg-[var(--color-success-50)] text-[var(--color-success-700)] border border-[var(--color-success-200)] flex items-center justify-center shrink-0">
                                      <Utensils className="w-3.5 h-3.5" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="font-semibold text-[var(--color-surface-900)] truncate">{res.item.name}</p>
                                      <p className="text-[11px] text-[var(--color-surface-500)] truncate">
                                        {res.item.group}
                                        {res.item.aliases.length > 0 ? ` · ${res.item.aliases.slice(0, 3).join(', ')}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="badge badge-success shrink-0 text-[10px]">
                                    IFCT 2017
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}

                        {/* 2. Indian Dishes Matches (approximate) */}
                        {ifctSuggestions.filter((r) => r.item.dataset !== 'ifct_2017').length > 0 && (
                          <div>
                            <div className="px-3.5 py-1.5 bg-[var(--color-accent-50)] text-[10px] font-bold text-[var(--color-accent-800)] uppercase tracking-wider">
                              Indian Dishes (Approximate)
                            </div>
                            {ifctSuggestions
                              .filter((r) => r.item.dataset !== 'ifct_2017')
                              .map((res) => (
                                <button
                                  key={res.item.id}
                                  type="button"
                                  onClick={() => handleSelectIFCTSuggestion(res)}
                                  className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--color-accent-50)]/60 transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="w-7 h-7 rounded-lg bg-[var(--color-accent-50)] text-[var(--color-accent-700)] border border-[var(--color-accent-200)] flex items-center justify-center shrink-0">
                                      <Utensils className="w-3.5 h-3.5" />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <p className="font-semibold text-[var(--color-surface-900)] truncate">{res.item.name}</p>
                                        {res.item.reliability === 'low' && (
                                          <span className="badge badge-danger text-[10px] py-0 px-1.5">
                                            values may be inaccurate
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-[var(--color-surface-500)] truncate">
                                        {res.item.group}
                                        {res.item.aliases && res.item.aliases.length > 0 ? ` · ${res.item.aliases.slice(0, 3).join(', ')}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="badge badge-accent shrink-0 text-[10px]">
                                    Dish Pre-fill
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}

                        {/* 3. Open Food Facts Matches */}
                        {suggestions.length > 0 && (
                          <div>
                            <div className="px-3.5 py-1.5 bg-[var(--color-surface-50)] text-[10px] font-bold text-[var(--color-surface-600)] uppercase tracking-wider">
                              Open Food Facts
                            </div>
                            {suggestions.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => handleSelectSuggestion(s)}
                                className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--color-primary-50)]/70 transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-7 h-7 rounded-lg bg-[var(--color-primary-50)] text-[var(--color-primary-700)] border border-[var(--color-primary-200)] flex items-center justify-center shrink-0">
                                    <Search className="w-3.5 h-3.5" />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[var(--color-surface-900)] truncate">{s.name}</p>
                                    <p className="text-[11px] text-[var(--color-surface-500)] truncate">
                                      {s.brand ? `${s.brand} · ` : ''}
                                      {s.category || 'Uncategorized'}
                                    </p>
                                  </div>
                                </div>
                                <span className="badge badge-primary shrink-0 text-[10px]">
                                  Open Food Facts
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Pre-fill Note */}
                    {preFillNote && (
                      <div className="mt-2.5 p-3 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-xs text-[var(--color-primary-900)] flex items-center gap-2">
                        <Info className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
                        <span>{preFillNote}</span>
                      </div>
                    )}
                  </div>

                  {/* Category */}
                  <div className="sm:col-span-7">
                    <label htmlFor="manual-food-category" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                      Category *
                    </label>
                    <select
                      id="manual-food-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as UnpackagedCategory)}
                      className="input"
                    >
                      {UNPACKAGED_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Amount + Unit */}
                  <div className="sm:col-span-5">
                    <label htmlFor="manual-food-amount" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                      Amount *
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="manual-food-amount"
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="1"
                        className="input w-1/2 font-mono tabular-nums"
                      />
                      <select
                        aria-label="Unit"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value as UnitType)}
                        className="input w-1/2"
                      >
                        {ALLOWED_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    {amount.trim() !== '' && (!Number.isFinite(Number(amount)) || Number(amount) <= 0) && (
                      <p className="mt-1 text-[11px] text-[var(--color-danger-700)]">
                        Enter a positive quantity greater than 0.
                      </p>
                    )}
                  </div>
                </div>

                {/* Conditional Ingredients input: only if category suggests multi-ingredient item or in step 2 */}
                {showIngredientsInput && (
                  <div>
                    <label htmlFor="manual-ingredients" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
                      Ingredients / Recipe Composition (Optional)
                    </label>
                    <textarea
                      id="manual-ingredients"
                      rows={2}
                      value={ingredientsText}
                      onChange={(e) => setIngredientsText(e.target.value)}
                      placeholder="e.g. Tomatoes, onions, olive oil, salt..."
                      className="input"
                    />
                    <p className="mt-1 text-[11px] text-[var(--color-surface-500)]">
                      List key ingredients separated by commas for accurate allergen screening.
                    </p>
                  </div>
                )}
              </div>

              {/* Step 2: Add nutrition facts (optional) */}
              <div className="border border-[var(--color-surface-200)] rounded-xl overflow-hidden">
                <details
                  open={step2Open}
                  onToggle={(e) => setStep2Open(e.currentTarget.open)}
                  className="group"
                >
                  <summary className="flex items-center justify-between p-4 bg-[var(--color-surface-50)] hover:bg-[var(--color-primary-50)]/60 cursor-pointer transition-colors list-none select-none">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display text-sm font-bold text-[var(--color-surface-900)]">
                        Step 2: Add nutrition facts (optional)
                      </h3>
                      <span className="text-[11px] text-[var(--color-surface-500)]">· only enter values you know</span>
                    </div>
                    <ChevronDown className="w-4 h-4 text-[var(--color-surface-500)] transition-transform group-open:rotate-180 shrink-0" />
                  </summary>

                  <div className="p-5 bg-white space-y-4 border-t border-[var(--color-surface-200)]">
                    <p className="text-xs text-[var(--color-surface-600)]">
                      Per 100g nutritional facts. Leave unknown fields blank; missing values remain marked unavailable rather than assumed zero.
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { id: 'nut-kcal', label: 'Energy (kcal)', val: energyKcal, set: setEnergyKcal },
                        { id: 'nut-sugars', label: 'Sugars (g)', val: sugars, set: setSugars },
                        { id: 'nut-protein', label: 'Protein (g)', val: protein, set: setProtein },
                        { id: 'nut-fat', label: 'Total Fat (g)', val: fat, set: setFat },
                        { id: 'nut-satfat', label: 'Sat. Fat (g)', val: saturatedFat, set: setSaturatedFat },
                        { id: 'nut-carbs', label: 'Carbs (g)', val: carbohydrates, set: setCarbohydrates },
                        { id: 'nut-sodium', label: 'Sodium (g)', val: sodium, set: setSodium },
                        { id: 'nut-fiber', label: 'Fiber (g)', val: fiber, set: setFiber },
                      ].map((f) => (
                        <div key={f.label}>
                          <label htmlFor={f.id} className="block text-[11px] font-medium text-[var(--color-surface-600)] mb-1">
                            {f.label}
                          </label>
                          <input
                            id={f.id}
                            type="number"
                            step="any"
                            min="0"
                            value={f.val}
                            onChange={(e) => f.set(e.target.value)}
                            placeholder="Unavailable"
                            className="input py-1.5 px-2.5 font-mono tabular-nums text-sm"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              </div>

              {error && (
                <div role="alert" className="p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={analyzing}
                  className="btn-primary px-6 py-2.5"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Analyzing Food Item...</span>
                    </>
                  ) : (
                    <>
                      <Utensils className="w-4 h-4" />
                      <span>{step2Open ? 'Analyze with Nutrition Facts' : 'Analyze Unpackaged Food'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* Neutral Footnote */}
          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--color-surface-100)]/70 border border-[var(--color-surface-200)] text-xs text-[var(--color-surface-600)] flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-[var(--color-surface-500)] shrink-0" />
            <span>
              Manually entered items are not verified through Open Food Facts. Missing nutrients are shown as unavailable.
            </span>
          </div>
        </div>

        {/* Quick Templates Sidebar */}
        <div className="lg:col-span-4 card p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--color-surface-900)]">
              Common Unpackaged Items
            </h2>
            <p className="text-xs text-[var(--color-surface-500)] mt-0.5">
              Tap an item to fill name, category, and typical quantity (nutritional facts stay blank):
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--color-surface-400)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Filter common unpackaged items"
              value={templateSearch}
              onChange={(e) => setTemplateSearch(e.target.value)}
              placeholder="Search templates..."
              className="input pl-8 pr-3 py-1.5 text-xs"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
            {['All', 'Grains & Rice', 'Vegetables', 'Fruits', 'Meat & Poultry', 'Fish & Seafood', 'Dairy & Eggs'].map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTemplateCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    templateCategoryFilter === cat
                      ? 'bg-[var(--color-primary-700)] text-white'
                      : 'bg-[var(--color-surface-100)] text-[var(--color-surface-600)] hover:bg-[var(--color-surface-200)]'
                  }`}
                >
                  {cat}
                </button>
              )
            )}
          </div>

          <div className="divide-y divide-[var(--color-surface-100)] max-h-[380px] overflow-y-auto pr-1">
            {filteredTemplates.length === 0 ? (
              <p className="text-xs text-[var(--color-surface-500)] py-6 text-center">No matching items</p>
            ) : (
              filteredTemplates.map((ex) => (
                <button
                  key={ex.name}
                  type="button"
                  onClick={() => handleSelectTemplate(ex)}
                  className="w-full py-2.5 text-left hover:bg-[var(--color-primary-50)]/60 px-2.5 rounded-lg transition-colors cursor-pointer flex items-center justify-between group"
                >
                  <div className="min-w-0 pr-2">
                    <p className="text-xs font-semibold text-[var(--color-surface-900)] group-hover:text-[var(--color-primary-700)] truncate">
                      {ex.name}
                    </p>
                    <p className="text-[10px] text-[var(--color-surface-500)]">
                      {ex.category} · {ex.defaultAmount} {ex.defaultUnit}
                    </p>
                  </div>
                  <span className="text-[11px] text-[var(--color-primary-700)] opacity-0 group-hover:opacity-100 transition-opacity font-semibold shrink-0">
                    + Fill
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
