/**
 * Grouped suggestion dropdown below the Manual Food Entry name field showing matches from
 * IFCT 2017 raw staples, Indian dishes (approximate), and Open Food Facts products.
 * Rendered by `GuidedEntryForm.tsx`; depends on `src/services/api.ts` types and `lucide-react`.
 */
import { Search, Utensils, X } from 'lucide-react';
import type { IFCTSearchResult, ProductData } from '../../services/api.ts';

interface SuggestionsDropdownProps {
  ifctSuggestions: IFCTSearchResult[];
  suggestions: ProductData[];
  onSelectIFCT: (res: IFCTSearchResult) => void;
  onSelectOFF: (product: ProductData) => void;
  onClose: () => void;
}

/**
 * Renders the food database autocomplete dropdown with source badges.
 *
 * @param props - Matched IFCT/dish and Open Food Facts items plus selection/close callbacks.
 * @returns Suggestions dropdown panel JSX element.
 */
export function SuggestionsDropdown({
  ifctSuggestions,
  suggestions,
  onSelectIFCT,
  onSelectOFF,
  onClose,
}: SuggestionsDropdownProps) {
  const ifctRaw = ifctSuggestions.filter((r) => r.item.dataset === 'ifct_2017');
  const indianDishes = ifctSuggestions.filter((r) => r.item.dataset !== 'ifct_2017');

  return (
    <div className="absolute z-20 left-0 right-0 mt-1.5 bg-white border border-[var(--color-surface-200)] rounded-2xl shadow-dropdown overflow-hidden divide-y divide-[var(--color-surface-100)] max-h-80 overflow-y-auto dropdown-enter">
      <div className="px-3.5 py-2 bg-[var(--color-surface-50)] text-[11px] font-semibold text-[var(--color-surface-600)] flex justify-between items-center sticky top-0 z-10 border-b border-[var(--color-surface-200)]">
        <span>Food Database Suggestions</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close suggestions"
          className="p-1 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] rounded-md cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 1. IFCT Matches (raw ingredients) */}
      {ifctRaw.length > 0 && (
        <div>
          <div className="px-3.5 py-1.5 bg-[var(--color-success-50)] text-[10px] font-bold text-[var(--color-success-700)] uppercase tracking-wider">
            IFCT 2017 (Raw Staples)
          </div>
          {ifctRaw.map((res) => (
            <button
              key={res.item.id}
              type="button"
              onClick={() => onSelectIFCT(res)}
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
              <span className="badge badge-success shrink-0 text-[10px]">IFCT 2017</span>
            </button>
          ))}
        </div>
      )}

      {/* 2. Indian Dishes Matches (approximate) */}
      {indianDishes.length > 0 && (
        <div>
          <div className="px-3.5 py-1.5 bg-[var(--color-accent-50)] text-[10px] font-bold text-[var(--color-accent-800)] uppercase tracking-wider">
            Indian Dishes (Approximate)
          </div>
          {indianDishes.map((res) => (
            <button
              key={res.item.id}
              type="button"
              onClick={() => onSelectIFCT(res)}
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
              <span className="badge badge-accent shrink-0 text-[10px]">Dish Pre-fill</span>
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
              onClick={() => onSelectOFF(s)}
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
              <span className="badge badge-primary shrink-0 text-[10px]">Open Food Facts</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
