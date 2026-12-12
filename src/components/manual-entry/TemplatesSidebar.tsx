/**
 * Right-hand sidebar of Common Unpackaged Items templates with live text search and category
 * filter pills. Pre-fills name/category/amount without inventing nutrition facts.
 * Rendered by `ManualEntrySection.tsx`; depends on `TEMPLATES` in `./constants.ts`.
 */
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TEMPLATES, type TemplateItem } from './constants.ts';

interface TemplatesSidebarProps {
  onSelectTemplate: (template: TemplateItem) => void;
}

const SIDEBAR_CATEGORIES = [
  'All',
  'Grains & Rice',
  'Vegetables',
  'Fruits',
  'Meat & Poultry',
  'Fish & Seafood',
  'Dairy & Eggs',
];

/**
 * Renders a searchable, category-filtered list of common unpackaged grocery templates.
 *
 * @param props - Callback triggered when a user taps a template row.
 * @returns Common templates sidebar card JSX element.
 */
export function TemplatesSidebar({ onSelectTemplate }: TemplatesSidebarProps) {
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<string>('All');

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

  return (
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
        {SIDEBAR_CATEGORIES.map((cat) => (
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
        ))}
      </div>

      <div className="divide-y divide-[var(--color-surface-100)] max-h-[380px] overflow-y-auto pr-1">
        {filteredTemplates.length === 0 ? (
          <p className="text-xs text-[var(--color-surface-500)] py-6 text-center">No matching items</p>
        ) : (
          filteredTemplates.map((ex) => (
            <button
              key={ex.name}
              type="button"
              onClick={() => onSelectTemplate(ex)}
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
  );
}
