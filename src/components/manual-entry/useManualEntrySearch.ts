/**
 * Custom React hook managing recent manual-entry purchases and debounced live search
 * against IFCT 2017 / Indian dishes (`api.searchIFCT`) and Open Food Facts (`api.searchProducts`).
 * Used by `ManualEntrySection.tsx`; depends on `src/services/api.ts`.
 */
import { useEffect, useRef, useState } from 'react';
import {
  api,
  type IFCTSearchResult,
  type ProductData,
  type PurchaseRecord,
} from '../../services/api.ts';

/**
 * Encapsulates recent manual purchases, debounced 300ms suggestion queries,
 * and outside-click dismissal for the suggestion dropdown.
 *
 * @returns Search state, suggestion arrays, recent purchases, ref, and trigger function.
 */
export function useManualEntrySearch() {
  const [ifctSuggestions, setIfctSuggestions] = useState<IFCTSearchResult[]>([]);
  const [suggestions, setSuggestions] = useState<ProductData[]>([]);
  const [searchingSuggestions, setSearchingSuggestions] = useState(false);
  const [showSuggestionsDropdown, setShowSuggestionsDropdown] = useState(false);
  const [recentPurchases, setRecentPurchases] = useState<PurchaseRecord[]>([]);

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
    function handleClickOutside(e: MouseEvent) {
      if (suggestionsBoxRef.current && !suggestionsBoxRef.current.contains(e.target as Node)) {
        setShowSuggestionsDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /**
   * Debounces (300 ms) parallel IFCT and Open Food Facts lookups for the typed food name.
   *
   * @param val - Raw food name string from the input field.
   */
  const scheduleSuggestionSearch = (val: string) => {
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

  return {
    ifctSuggestions,
    suggestions,
    searchingSuggestions,
    showSuggestionsDropdown,
    setShowSuggestionsDropdown,
    recentPurchases,
    suggestionsBoxRef,
    scheduleSuggestionSearch,
  };
}
