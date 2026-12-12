/**
 * Guided 2-step unpackaged food entry form: Step 1 collects item name, category, quantity,
 * and live database suggestions; Step 2 adds optional per-100g nutrition facts.
 * Rendered by `ManualEntrySection.tsx`; depends on `./SuggestionsDropdown.tsx` and `./constants.ts`.
 */
import { AlertCircle, ChevronDown, Info, Loader2, Utensils } from 'lucide-react';
import type { FormEvent, RefObject } from 'react';
import type { IFCTSearchResult, ProductData } from '../../services/api.ts';
import {
  ALLOWED_UNITS,
  UNPACKAGED_CATEGORIES,
  type NutritionFormFields,
  type UnitType,
  type UnpackagedCategory,
} from './constants.ts';
import { SuggestionsDropdown } from './SuggestionsDropdown.tsx';

interface GuidedEntryFormProps {
  name: string;
  category: UnpackagedCategory;
  amount: string;
  unit: UnitType;
  nutrition: NutritionFormFields;
  step2Open: boolean;
  preFillNote: string | null;
  analyzing: boolean;
  error: string | null;
  ifctSuggestions: IFCTSearchResult[];
  suggestions: ProductData[];
  searchingSuggestions: boolean;
  showSuggestionsDropdown: boolean;
  suggestionsBoxRef: RefObject<HTMLDivElement | null>;
  onNameChange: (val: string) => void;
  onFocusName: () => void;
  onCloseSuggestions: () => void;
  onSelectIFCT: (res: IFCTSearchResult) => void;
  onSelectOFF: (product: ProductData) => void;
  onCategoryChange: (val: UnpackagedCategory) => void;
  onAmountChange: (val: string) => void;
  onUnitChange: (val: UnitType) => void;
  onNutritionChange: <K extends keyof NutritionFormFields>(key: K, val: string) => void;
  onToggleStep2: (open: boolean) => void;
  onSubmit: (e: FormEvent) => void;
}

/**
 * Renders the Guided 2-step form card with live IFCT/OFF autocomplete dropdown
 * and collapsible per-100g nutrition inputs.
 *
 * @param props - Controlled form state, search dropdown state, and field/submit callbacks.
 * @returns Guided 2-step form JSX element.
 */
export function GuidedEntryForm({
  name,
  category,
  amount,
  unit,
  nutrition,
  step2Open,
  preFillNote,
  analyzing,
  error,
  ifctSuggestions,
  suggestions,
  searchingSuggestions,
  showSuggestionsDropdown,
  suggestionsBoxRef,
  onNameChange,
  onFocusName,
  onCloseSuggestions,
  onSelectIFCT,
  onSelectOFF,
  onCategoryChange,
  onAmountChange,
  onUnitChange,
  onNutritionChange,
  onToggleStep2,
  onSubmit,
}: GuidedEntryFormProps) {
  const showIngredientsInput = category === 'Other Unpackaged Food' || step2Open;

  const nutrientFields: Array<{
    id: string;
    label: string;
    key: keyof NutritionFormFields;
  }> = [
    { id: 'nut-kcal', label: 'Energy (kcal)', key: 'energyKcal' },
    { id: 'nut-sugars', label: 'Sugars (g)', key: 'sugars' },
    { id: 'nut-protein', label: 'Protein (g)', key: 'protein' },
    { id: 'nut-fat', label: 'Total Fat (g)', key: 'fat' },
    { id: 'nut-satfat', label: 'Sat. Fat (g)', key: 'saturatedFat' },
    { id: 'nut-carbs', label: 'Carbs (g)', key: 'carbohydrates' },
    { id: 'nut-sodium', label: 'Sodium (g)', key: 'sodium' },
    { id: 'nut-fiber', label: 'Fiber (g)', key: 'fiber' },
  ];

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-6">
      {/* Step 1: What did you buy? */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            What did you buy?
          </h2>
          <span className="badge badge-primary">Required</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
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
                onChange={(e) => onNameChange(e.target.value)}
                onFocus={onFocusName}
                placeholder="e.g. Basmati Rice, Fresh Spinach, Okra"
                className="input pr-9"
              />
              {searchingSuggestions && (
                <Loader2 className="w-4 h-4 text-[var(--color-primary-600)] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>
            <p className="mt-1 text-[11px] text-[var(--color-surface-500)]">
              Type at least 2 characters for Drop-Down menu.
            </p>

            {showSuggestionsDropdown && (ifctSuggestions.length > 0 || suggestions.length > 0) && (
              <SuggestionsDropdown
                ifctSuggestions={ifctSuggestions}
                suggestions={suggestions}
                onSelectIFCT={onSelectIFCT}
                onSelectOFF={onSelectOFF}
                onClose={onCloseSuggestions}
              />
            )}

            {preFillNote && (
              <div className="mt-2.5 p-3 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-xs text-[var(--color-primary-900)] flex items-center gap-2">
                <Info className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
                <span>{preFillNote}</span>
              </div>
            )}
          </div>

          <div className="sm:col-span-7">
            <label htmlFor="manual-food-category" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
              Category *
            </label>
            <select
              id="manual-food-category"
              value={category}
              onChange={(e) => onCategoryChange(e.target.value as UnpackagedCategory)}
              className="input"
            >
              {UNPACKAGED_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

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
                onChange={(e) => onAmountChange(e.target.value)}
                placeholder="1"
                className="input w-1/2 font-mono tabular-nums"
              />
              <select
                aria-label="Unit"
                value={unit}
                onChange={(e) => onUnitChange(e.target.value as UnitType)}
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

        {showIngredientsInput && (
          <div>
            <label htmlFor="manual-ingredients" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1.5">
              Ingredients / Recipe Composition (Optional)
            </label>
            <textarea
              id="manual-ingredients"
              rows={2}
              value={nutrition.ingredientsText}
              onChange={(e) => onNutritionChange('ingredientsText', e.target.value)}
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
          onToggle={(e) => onToggleStep2(e.currentTarget.open)}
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
              {nutrientFields.map((f) => (
                <div key={f.label}>
                  <label htmlFor={f.id} className="block text-[11px] font-medium text-[var(--color-surface-600)] mb-1">
                    {f.label}
                  </label>
                  <input
                    id={f.id}
                    type="number"
                    step="any"
                    min="0"
                    value={nutrition[f.key]}
                    onChange={(e) => onNutritionChange(f.key, e.target.value)}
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
  );
}
