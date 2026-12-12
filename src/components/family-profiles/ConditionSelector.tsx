/**
 * Accessible searchable health-condition combobox, multi-field preview panel with per-item
 * checkboxes, and removable condition tags rendered inside `MemberProfileForm`.
 * Displays unchecked-rule guidance (`checked: false`) and the medical disclaimer without
 * modifying allergies or sending any health data to external AI services.
 */
import { AlertCircle, Check, HeartPulse, Info, Search, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { HealthConditionRecord } from '../../services/api.ts';
import {
  filterConditionsByQuery,
  type ConditionPreviewSelection,
} from './conditionHelpers.ts';

interface ConditionSelectorProps {
  catalog: HealthConditionRecord[];
  loading: boolean;
  selectedConditionIds: string[];
  onApplyCondition: (
    condition: HealthConditionRecord,
    selected: ConditionPreviewSelection
  ) => void;
  onRemoveCondition: (conditionId: string) => void;
}

/**
 * Renders the `"Add health condition"` searchable combobox (English + Malayalam/Manglish aliases),
 * interactive preview card with checkboxes + `"Apply"`, and removable selected condition tags.
 *
 * @param props - Curated condition catalog, selected IDs, and apply/remove handlers.
 * @returns JSX element for the health conditions editor block.
 */
export function ConditionSelector({
  catalog,
  loading,
  selectedConditionIds,
  onApplyCondition,
  onRemoveCondition,
}: ConditionSelectorProps) {
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [previewCondition, setPreviewCondition] = useState<HealthConditionRecord | null>(null);
  const [checkedRestrictions, setCheckedRestrictions] = useState<Set<string>>(new Set());
  const [checkedAvoid, setCheckedAvoid] = useState<Set<string>>(new Set());
  const [checkedPreferences, setCheckedPreferences] = useState<Set<string>>(new Set());
  const [dropdownStyle, setDropdownStyle] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputWrapperRef = useRef<HTMLDivElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const inputId = useId();

  const filtered = useMemo(() => filterConditionsByQuery(catalog, query), [catalog, query]);

  const conditionMap = useMemo(
    () => new Map(catalog.map((c) => [c.id, c])),
    [catalog]
  );

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, filtered.length]);

  const updateDropdownPosition = useCallback(() => {
    const el = inputWrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const preferredHeight = 240;

    if (spaceBelow >= 150 || spaceBelow >= spaceAbove) {
      setDropdownStyle({
        top: rect.bottom + 6,
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(120, Math.min(preferredHeight, spaceBelow)),
      });
    } else {
      const clampedHeight = Math.max(120, Math.min(preferredHeight, spaceAbove));
      setDropdownStyle({
        top: Math.max(8, rect.top - clampedHeight - 6),
        left: rect.left,
        width: rect.width,
        maxHeight: clampedHeight,
      });
    }
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    updateDropdownPosition();
    const handleReposition = () => updateDropdownPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [dropdownOpen, updateDropdownPosition, filtered.length]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const inContainer = containerRef.current?.contains(target);
      const inListbox = listboxRef.current?.contains(target);
      if (!inContainer && !inListbox) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openPreview = (cond: HealthConditionRecord) => {
    setPreviewCondition(cond);
    setCheckedRestrictions(new Set(cond.dietaryRestrictions));
    setCheckedAvoid(new Set(cond.foodsToAvoid));
    setCheckedPreferences(new Set(cond.nutritionalPreferences));
    setDropdownOpen(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setDropdownOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter') {
      if (dropdownOpen && filtered[highlightedIndex]) {
        e.preventDefault();
        openPreview(filtered[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      if (dropdownOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setDropdownOpen(false);
      }
    }
  };

  const togglePreviewItem = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    value: string
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  };

  const handleApply = () => {
    if (!previewCondition) return;
    onApplyCondition(previewCondition, {
      dietaryRestrictions: previewCondition.dietaryRestrictions.filter((v) =>
        checkedRestrictions.has(v)
      ),
      foodsToAvoid: previewCondition.foodsToAvoid.filter((v) => checkedAvoid.has(v)),
      nutritionalPreferences: previewCondition.nutritionalPreferences.filter((v) =>
        checkedPreferences.has(v)
      ),
    });
    setPreviewCondition(null);
    setQuery('');
  };

  const totalCheckedInPreview =
    checkedRestrictions.size + checkedAvoid.size + checkedPreferences.size;

  return (
    <div ref={containerRef} className="p-3.5 rounded-xl bg-[var(--color-primary-300)] border border-[var(--color-surface-200)] space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <HeartPulse className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
          <label
            htmlFor={inputId}
            className="text-xs font-semibold text-[var(--color-surface-800)]"
          >
            Add health condition
          </label>
        </div>
        <span className="text-[10px] font-medium text-[var(--color-surface-500)]">
          Optional · Auto-fills restrictions &amp; preferences
        </span>
      </div>

      {/* Selected Condition Tags */}
      {selectedConditionIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Selected health conditions">
          {selectedConditionIds.map((cid) => {
            const cond = conditionMap.get(cid);
            const label = cond?.name || cid;
            return (
              <span
                key={cid}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--color-primary-50)] text-[var(--color-primary-900)] border border-[var(--color-primary-200)]"
              >
                <span>{label}</span>
                <button
                  type="button"
                  onClick={() => onRemoveCondition(cid)}
                  aria-label={`Remove condition ${label}`}
                  className="p-0.5 rounded-full hover:bg-[var(--color-primary-200)] text-[var(--color-primary-800)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Searchable Combobox */}
      <div className="relative" ref={inputWrapperRef}>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--color-surface-400)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id={inputId}
            type="text"
            role="combobox"
            aria-label="Add health condition"
            aria-expanded={dropdownOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              dropdownOpen && filtered[highlightedIndex]
                ? `${listboxId}-opt-${filtered[highlightedIndex].id}`
                : undefined
            }
            disabled={loading && catalog.length === 0}
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              loading && catalog.length === 0
                ? 'Loading health conditions...'
                : 'Search e.g. Diabetes, പ്രമേഹം, Hypertension, PCOS...'
            }
            className="input w-full pl-8 pr-3 py-2 text-xs"
          />
        </div>

        {dropdownOpen &&
          catalog.length > 0 &&
          dropdownStyle &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              aria-label="Health condition suggestions"
              style={{
                position: 'fixed',
                top: dropdownStyle.top,
                left: dropdownStyle.left,
                width: dropdownStyle.width,
                maxHeight: dropdownStyle.maxHeight,
              }}
              className="z-[85] overflow-y-auto bg-white border border-[var(--color-surface-200)] rounded-xl shadow-[var(--shadow-dropdown)] py-1"
            >
              {filtered.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-[var(--color-surface-500)]">
                  No listed condition matches &ldquo;{query}&rdquo;. Other / not listed? Type your rules directly below.
                </div>
              ) : (
                filtered.map((cond, idx) => {
                  const isSelected = selectedConditionIds.includes(cond.id);
                  const isHighlighted = idx === highlightedIndex;
                  const malayalamAlias = cond.aliases.find((a) => /[\u0D00-\u0D7F]/.test(a));
                  return (
                    <button
                      key={cond.id}
                      id={`${listboxId}-opt-${cond.id}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => openPreview(cond)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                        isHighlighted
                          ? 'bg-[var(--color-primary-50)] text-[var(--color-primary-900)]'
                          : 'text-[var(--color-surface-800)] hover:bg-[var(--color-surface-50)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">
                          {cond.name}
                          {malayalamAlias && (
                            <span className="font-normal text-[var(--color-surface-500)] ml-1.5">
                              ({malayalamAlias})
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-[var(--color-surface-500)] truncate">
                          {cond.category} ·{' '}
                          {cond.dietaryRestrictions.length +
                            cond.foodsToAvoid.length +
                            cond.nutritionalPreferences.length}{' '}
                          suggested items
                        </p>
                      </div>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--color-primary-700)] shrink-0">
                          <Check className="w-3 h-3" />
                          Added
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>,
            document.body
          )}
      </div>

      {/* Preview Box before Applying */}
      {previewCondition && (
        <div
          role="region"
          aria-label={`Preview items for ${previewCondition.name}`}
          className="p-3.5 rounded-xl bg-white border border-[var(--color-primary-200)] shadow-xs space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[var(--color-surface-900)]">
                Apply guidance for {previewCondition.name}
              </p>
              <p className="text-[11px] text-[var(--color-surface-600)] mt-0.5 leading-relaxed">
                {previewCondition.notes}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewCondition(null)}
              aria-label="Close condition preview"
              className="p-1 rounded-lg text-[var(--color-surface-500)] hover:bg-[var(--color-surface-100)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            {previewCondition.dietaryRestrictions.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-[var(--color-surface-700)] mb-1">
                  Dietary Restrictions
                </p>
                <div className="space-y-1">
                  {previewCondition.dietaryRestrictions.map((val) => {
                    const uncheckedByRules = previewCondition.valueChecks?.[val]?.checked === false;
                    return (
                      <label key={val} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkedRestrictions.has(val)}
                          onChange={() => togglePreviewItem(setCheckedRestrictions, val)}
                          className="mt-0.5"
                        />
                        <div>
                          <span className="font-medium text-[var(--color-surface-800)]">{val}</span>
                          {uncheckedByRules && (
                            <span className="block text-[10px] text-[var(--color-warning-800)]">
                              Saved to the profile, but not checked automatically yet.
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {previewCondition.foodsToAvoid.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-[var(--color-surface-700)] mb-1">
                  Foods / Ingredients to Avoid
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {previewCondition.foodsToAvoid.map((val) => (
                    <label key={val} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkedAvoid.has(val)}
                        onChange={() => togglePreviewItem(setCheckedAvoid, val)}
                      />
                      <span className="text-[var(--color-surface-800)]">{val}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {previewCondition.nutritionalPreferences.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-[var(--color-surface-700)] mb-1">
                  Nutritional Preferences
                </p>
                <div className="space-y-1">
                  {previewCondition.nutritionalPreferences.map((val) => {
                    const uncheckedByRules = previewCondition.valueChecks?.[val]?.checked === false;
                    return (
                      <label key={val} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkedPreferences.has(val)}
                          onChange={() => togglePreviewItem(setCheckedPreferences, val)}
                          className="mt-0.5"
                        />
                        <div>
                          <span className="font-medium text-[var(--color-surface-800)]">{val}</span>
                          {uncheckedByRules && (
                            <span className="block text-[10px] text-[var(--color-warning-800)]">
                              Saved to the profile, but not checked automatically yet.
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-surface-100)]">
            <span className="text-[10px] text-[var(--color-surface-500)]">
              Sources: {previewCondition.sources.join(' · ')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewCondition(null)}
                className="btn-secondary text-xs py-1 px-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                disabled={totalCheckedInPreview === 0}
                className="btn-primary text-xs py-1 px-3"
              >
                Apply ({totalCheckedInPreview})
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-1 text-[11px] text-[var(--color-surface-600)]">
        <p className="flex items-start gap-1.5">
          <Info className="w-3.5 h-3.5 text-[var(--color-surface-400)] shrink-0 mt-0.5" />
          <span>
            <strong className="text-[var(--color-surface-700)]">Other / not listed?</strong>{' '}
            You can type any entries manually in the fields below. Allergies are never filled automatically.
          </span>
        </p>
        <p className="flex items-start gap-1.5 text-[var(--color-warning-800)]">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            General dietary guidance, not medical advice. Please confirm with a doctor or dietitian.
          </span>
        </p>
      </div>
    </div>
  );
}
