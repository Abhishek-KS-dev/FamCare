/**
 * Categories, measurement units, preset food templates, and optional nutrition-field helpers
 * shared across the Manual Food Entry components (`ManualEntrySection`, `GuidedEntryForm`, `TemplatesSidebar`).
 * Contains no API or component dependencies.
 */

export const UNPACKAGED_CATEGORIES = [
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

export type UnpackagedCategory = (typeof UNPACKAGED_CATEGORIES)[number];

export const ALLOWED_UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'bunch', 'bag'] as const;
export type UnitType = (typeof ALLOWED_UNITS)[number];

export interface SpeechLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const DEFAULT_SPEECH_LANGUAGE = 'en-IN';
export const SPEECH_LANGUAGE_STORAGE_KEY = 'famcare_quick_text_speech_lang';

/**
 * Configurable speech recognition languages shown in the Quick Text language selector.
 * Add entries here (`{ code, label, nativeLabel }`) to support additional regions/languages.
 */
export const SPEECH_LANGUAGES: readonly SpeechLanguageOption[] = [
  { code: 'en-IN', label: 'English (India)', nativeLabel: 'English' },
  { code: 'ml-IN', label: 'Malayalam', nativeLabel: 'മലയാളം' },
];

export type SpeechLanguageCode = string;

export interface TemplateItem {
  name: string;
  category: UnpackagedCategory;
  defaultAmount: string;
  defaultUnit: UnitType;
  ingredients?: string;
}

export interface NutritionFormFields {
  ingredientsText: string;
  energyKcal: string;
  carbohydrates: string;
  sugars: string;
  protein: string;
  fat: string;
  saturatedFat: string;
  sodium: string;
  fiber: string;
}

export const EMPTY_NUTRITION_FIELDS: NutritionFormFields = {
  ingredientsText: '',
  energyKcal: '',
  carbohydrates: '',
  sugars: '',
  protein: '',
  fat: '',
  saturatedFat: '',
  sodium: '',
  fiber: '',
};

export const TEMPLATES: TemplateItem[] = [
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
 * Converts a nutrition text field value into a non-negative finite number or `null`.
 *
 * @param v - Input string from an optional Step 2 nutrition field.
 * @returns Parsed non-negative number, or `null` when left empty/invalid.
 */
export function toOptNum(v: string): number | null {
  const trimmed = v.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
