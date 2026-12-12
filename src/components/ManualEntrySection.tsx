/**
 * Manual Food Entry screen supporting a 2-step Guided form (with IFCT 2017, Indian dishes,
 * and Open Food Facts live search suggestions, common templates, and recent manual items)
 * plus a Quick Text natural-language entry mode. Connects to `api.searchIFCT`,
 * `api.searchProducts`, `api.listPurchases`, and `api.analyzeWithAgent`.
 */
import { Clock, Info, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  type AgentAnalysisReport,
  type FamilyMemberRecord,
  type IFCTSearchResult,
  type ProductData,
  type PurchaseRecord,
  type QuickParseItem,
  type QuickParseMatchCandidate,
} from '../services/api.ts';
import {
  ALLOWED_UNITS,
  DEFAULT_SPEECH_LANGUAGE,
  EMPTY_NUTRITION_FIELDS,
  SPEECH_LANGUAGES,
  SPEECH_LANGUAGE_STORAGE_KEY,
  toOptNum,
  UNPACKAGED_CATEGORIES,
  type NutritionFormFields,
  type SpeechLanguageCode,
  type TemplateItem,
  type UnitType,
  type UnpackagedCategory,
} from './manual-entry/constants.ts';
import { GuidedEntryForm } from './manual-entry/GuidedEntryForm.tsx';
import { inferCategoryFromName, parseNaturalLanguageInput } from './manual-entry/naturalLanguage.ts';
import { QuickTextPanel, type VoiceToastState } from './manual-entry/QuickTextPanel.tsx';
import {
  runBulkAnalyzeAndLog,
  type BulkAnalyzeSummary,
} from './manual-entry/bulkAnalyzeHelpers.ts';
import { TemplatesSidebar } from './manual-entry/TemplatesSidebar.tsx';
import { useManualEntrySearch } from './manual-entry/useManualEntrySearch.ts';
import { useSpeechRecognition } from './manual-entry/useSpeechRecognition.ts';
import { findMatchingReviewItemIndex, parseVoiceCommand } from './manual-entry/voiceCommands.ts';

export { parseNaturalLanguageInput };

interface ManualEntrySectionProps {
  selectedMember: FamilyMemberRecord | null;
  selectedMemberIds?: string[];
  activeFamilyId?: string;
  onAnalysisComplete: (report: AgentAnalysisReport) => void;
  onPurchaseSaved?: () => Promise<void>;
}

/**
 * Manual Food Entry section allowing users to log unpackaged foods via Guided 2-step entry,
 * Quick natural-language entry, recent purchases, or common templates. Depends on `api.searchIFCT`,
 * `api.searchProducts`, `api.listPurchases`, `api.analyzeWithAgent`, and `selectedMember` state from `App.tsx`.
 *
 * @param props - Active `selectedMember` and `onAnalysisComplete` callback.
 * @returns JSX element for Manual Food Entry.
 */
export function ManualEntrySection({
  selectedMember,
  selectedMemberIds,
  activeFamilyId = '',
  onAnalysisComplete,
  onPurchaseSaved,
}: ManualEntrySectionProps) {
  const effectiveMemberIds =
    selectedMemberIds !== undefined
      ? selectedMemberIds
      : selectedMember
        ? [selectedMember.id]
        : [];
  const [activeTab, setActiveTab] = useState<'guided' | 'quick'>('guided');

  // Step 1: Basic Information
  const [name, setName] = useState('');
  const [category, setCategory] = useState<UnpackagedCategory>('Vegetables');
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState<UnitType>('kg');
  const [preFillNote, setPreFillNote] = useState<string | null>(null);
  const [selectedFromDropdown, setSelectedFromDropdown] = useState(false);

  // Step 2: Nutrition facts (optional)
  const [step2Open, setStep2Open] = useState(false);
  const [nutrition, setNutrition] = useState<NutritionFormFields>(EMPTY_NUTRITION_FIELDS);

  // Quick Text & Voice state
  const [quickText, setQuickText] = useState('');
  const [parsingQuick, setParsingQuick] = useState(false);
  const [reviewItems, setReviewItems] = useState<QuickParseItem[]>([]);
  const [quickOrchestrationMode, setQuickOrchestrationMode] = useState<'gemini_agent' | 'deterministic_fallback'>(
    'deterministic_fallback'
  );
  const [quickTruncated, setQuickTruncated] = useState(false);
  const [quickStatusMessage, setQuickStatusMessage] = useState('');
  const [quickInfoNotice, setQuickInfoNotice] = useState<string | null>(null);
  const [pricesById, setPricesById] = useState<Record<string, string>>({});
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    name: string;
  } | null>(null);
  const [bulkSummary, setBulkSummary] = useState<BulkAnalyzeSummary | null>(null);
  const [bulkActionError, setBulkActionError] = useState<string | null>(null);
  const [speechLanguage, setSpeechLanguage] = useState<SpeechLanguageCode>(() => {
    try {
      const saved = window.localStorage.getItem(SPEECH_LANGUAGE_STORAGE_KEY);
      if (saved && SPEECH_LANGUAGES.some((lang) => lang.code === saved)) {
        return saved;
      }
    } catch {
      // Ignore localStorage read errors (e.g. private browsing / restricted storage).
    }
    return DEFAULT_SPEECH_LANGUAGE;
  });
  const [voiceToast, setVoiceToast] = useState<VoiceToastState | null>(null);

  const quickTextRef = useRef(quickText);
  const reviewItemsRef = useRef(reviewItems);
  const undoSnapshotRef = useRef<{ quickText: string; reviewItems: QuickParseItem[] } | null>(null);
  const pendingSpeechSegmentsRef = useRef<string[]>([]);
  const speechDebounceTimerRef = useRef<number | null>(null);
  const voiceToastTimerRef = useRef<number | null>(null);
  const stopListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    quickTextRef.current = quickText;
  }, [quickText]);

  useEffect(() => {
    reviewItemsRef.current = reviewItems;
  }, [reviewItems]);

  useEffect(() => {
    return () => {
      if (speechDebounceTimerRef.current !== null) window.clearTimeout(speechDebounceTimerRef.current);
      if (voiceToastTimerRef.current !== null) window.clearTimeout(voiceToastTimerRef.current);
    };
  }, []);

  const appendSpeechSegment = (existing: string, segment: string): string => {
    const cleanSeg = segment.trim();
    if (!cleanSeg) return existing;
    if (!existing.trim()) return cleanSeg;
    if (/[,\n;]\s*$/.test(existing)) {
      return `${existing}${/\s$/.test(existing) ? '' : ' '}${cleanSeg}`;
    }
    return `${existing.trimEnd()}, ${cleanSeg}`;
  };

  const showVoiceToast = useCallback((message: string, canUndo: boolean) => {
    if (voiceToastTimerRef.current !== null) {
      window.clearTimeout(voiceToastTimerRef.current);
    }
    setVoiceToast({ id: Date.now(), message, canUndo });
    voiceToastTimerRef.current = window.setTimeout(() => {
      setVoiceToast(null);
      voiceToastTimerRef.current = null;
    }, 7000);
  }, []);

  const flushPendingSpeechParse = useCallback(async () => {
    if (speechDebounceTimerRef.current !== null) {
      window.clearTimeout(speechDebounceTimerRef.current);
      speechDebounceTimerRef.current = null;
    }
    const segments = pendingSpeechSegmentsRef.current.splice(0);
    const chunk = segments.join(', ').trim();
    if (!chunk) return;

    setParsingQuick(true);
    try {
      const response = await api.quickParse(chunk);
      if (response.items.length === 0) return;

      const stamp = Date.now();
      const appended = response.items.map((item, idx) => ({
        ...item,
        id: `qp-voice-${stamp}-${idx}`,
      }));

      setReviewItems((prev) => {
        // Append only newly dictated items without wiping rows the user has already edited.
        const merged = [...prev, ...appended];
        const needsCount = merged.filter((entry) => entry.needsReview).length;
        setQuickStatusMessage(
          `Added ${appended.length} dictated item${appended.length === 1 ? '' : 's'} · ${merged.length} total${
            needsCount > 0 ? ` (${needsCount} needing review)` : ''
          }.`
        );
        return merged;
      });
      setQuickOrchestrationMode(response.orchestrationMode);
      if (response.truncated) setQuickTruncated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse dictated speech segment.');
    } finally {
      setParsingQuick(false);
    }
  }, []);

  const scheduleIncrementalSpeechParse = useCallback(() => {
    if (speechDebounceTimerRef.current !== null) {
      window.clearTimeout(speechDebounceTimerRef.current);
    }
    speechDebounceTimerRef.current = window.setTimeout(() => {
      void flushPendingSpeechParse();
    }, 600);
  }, [flushPendingSpeechParse]);

  const handleFinalSpeechSegment = useCallback(
    (segment: string) => {
      const command = parseVoiceCommand(segment);
      if (command) {
        if (command.type === 'done') {
          stopListeningRef.current();
          void flushPendingSpeechParse();
          showVoiceToast('Stopped voice dictation ("done").', false);
          return;
        }

        if (command.type === 'clear_all') {
          undoSnapshotRef.current = {
            quickText: quickTextRef.current,
            reviewItems: reviewItemsRef.current,
          };
          pendingSpeechSegmentsRef.current = [];
          if (speechDebounceTimerRef.current !== null) {
            window.clearTimeout(speechDebounceTimerRef.current);
            speechDebounceTimerRef.current = null;
          }
          setQuickText('');
          setReviewItems([]);
          setQuickTruncated(false);
          setQuickStatusMessage('Cleared grocery list via voice command.');
          showVoiceToast('Cleared all items ("clear all").', true);
          return;
        }

        if (command.type === 'remove') {
          const currentItems = reviewItemsRef.current;
          const idx = findMatchingReviewItemIndex(currentItems, command.target);
          if (idx === -1) {
            showVoiceToast(`Could not find "${command.target}" in the review list.`, false);
            return;
          }
          const removed = currentItems[idx];
          undoSnapshotRef.current = {
            quickText: quickTextRef.current,
            reviewItems: currentItems,
          };
          const next = currentItems.filter((_, i) => i !== idx);
          setReviewItems(next);
          setQuickStatusMessage(`Removed "${removed.parsed.name}" (${next.length} remaining).`);
          showVoiceToast(`Removed "${removed.parsed.name}".`, true);
          return;
        }

        if (command.type === 'change') {
          const currentItems = reviewItemsRef.current;
          const idx = findMatchingReviewItemIndex(currentItems, command.target);
          if (idx === -1) {
            showVoiceToast(`Could not find "${command.target}" to update.`, false);
            return;
          }
          const targetItem = currentItems[idx];
          undoSnapshotRef.current = {
            quickText: quickTextRef.current,
            reviewItems: currentItems,
          };
          const nextUnit = command.unit || targetItem.parsed.unit;
          const next = currentItems.map((entry, i) =>
            i === idx
              ? {
                  ...entry,
                  parsed: {
                    ...entry.parsed,
                    quantityValue: command.quantityValue,
                    unit: nextUnit,
                  },
                }
              : entry
          );
          setReviewItems(next);
          setQuickStatusMessage(
            `Updated "${targetItem.parsed.name}" to ${command.quantityValue} ${nextUnit}.`
          );
          showVoiceToast(
            `Changed "${targetItem.parsed.name}" to ${command.quantityValue} ${nextUnit}.`,
            true
          );
          return;
        }
      }

      setError(null);
      setQuickText((prev) => appendSpeechSegment(prev, segment));
      pendingSpeechSegmentsRef.current.push(segment);
      scheduleIncrementalSpeechParse();
    },
    [flushPendingSpeechParse, scheduleIncrementalSpeechParse, showVoiceToast]
  );

  const handleChangeSpeechLanguage = useCallback((nextLang: SpeechLanguageCode) => {
    const valid = SPEECH_LANGUAGES.some((l) => l.code === nextLang)
      ? nextLang
      : DEFAULT_SPEECH_LANGUAGE;
    setSpeechLanguage(valid);
    try {
      window.localStorage.setItem(SPEECH_LANGUAGE_STORAGE_KEY, valid);
    } catch {
      // Ignore localStorage write errors.
    }
  }, []);

  const {
    isSupported: speechSupported,
    voiceMode,
    isListening,
    isTranscribing,
    interimTranscript,
    permissionDenied,
    speechError,
    languageFallbackHint,
    clearLanguageFallbackHint,
    startListening,
    stopListening,
  } = useSpeechRecognition({
    language: speechLanguage,
    onFinalSegment: handleFinalSpeechSegment,
    onLanguageFallback: (fallbackLang) => {
      handleChangeSpeechLanguage(fallbackLang);
    },
  });

  useEffect(() => {
    stopListeningRef.current = stopListening;
  }, [stopListening]);

  const handleUndoVoiceCommand = () => {
    const snap = undoSnapshotRef.current;
    if (!snap) return;
    undoSnapshotRef.current = null;
    setQuickText(snap.quickText);
    setReviewItems(snap.reviewItems);
    setQuickStatusMessage(`Restored ${snap.reviewItems.length} item${snap.reviewItems.length === 1 ? '' : 's'}.`);
    setVoiceToast(null);
  };

  // UI state
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    ifctSuggestions,
    suggestions,
    searchingSuggestions,
    showSuggestionsDropdown,
    setShowSuggestionsDropdown,
    recentPurchases,
    suggestionsBoxRef,
    scheduleSuggestionSearch,
  } = useManualEntrySearch();

  const updateNutritionField = <K extends keyof NutritionFormFields>(key: K, val: string) => {
    setNutrition((prev) => ({ ...prev, [key]: val }));
  };

  const handleNameChange = (val: string) => {
    setName(val);
    setPreFillNote(null);
    setSelectedFromDropdown(false);
    scheduleSuggestionSearch(val);
  };

  /**
   * Populates the Guided form with an IFCT 2017 or prepared Indian dish match's name,
   * category, and editable per-100g nutrition fields, adding a dataset-specific accuracy notice.
   *
   * @param res - Selected `IFCTSearchResult` item from the suggestion dropdown.
   */
  const handleSelectIFCTSuggestion = (res: IFCTSearchResult) => {
    const item = res.item;
    setName(item.name);
    if (item.group && UNPACKAGED_CATEGORIES.includes(item.group as UnpackagedCategory)) {
      setCategory(item.group as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(item.name));
    }

    setNutrition({
      ingredientsText: item.name,
      energyKcal: item.per100g.energyKcal !== null ? String(item.per100g.energyKcal) : '',
      carbohydrates: item.per100g.carbohydrates !== null ? String(item.per100g.carbohydrates) : '',
      sugars: item.per100g.sugars !== null ? String(item.per100g.sugars) : '',
      protein: item.per100g.protein !== null ? String(item.per100g.protein) : '',
      fat: item.per100g.fat !== null ? String(item.per100g.fat) : '',
      saturatedFat: item.per100g.saturatedFat !== null ? String(item.per100g.saturatedFat) : '',
      sodium: item.per100g.sodium !== null ? String(item.per100g.sodium) : '',
      fiber: item.per100g.fiber !== null ? String(item.per100g.fiber) : '',
    });

    if (item.dataset === 'ifct_2017') {
      setPreFillNote('IFCT 2017, raw, per 100 g edible portion');
    } else {
      let note = 'Approximate values for a prepared dish. The serving basis of this dataset is not verified, so please check them before analyzing.';
      if (item.reliability === 'low') {
        note += ' These values were flagged as unreliable.';
      }
      setPreFillNote(note);
    }
    setSelectedFromDropdown(true);
    setShowSuggestionsDropdown(false);
  };

  /**
   * Populates the Guided form with values from a similar Open Food Facts product suggestion
   * while keeping all fields editable and warning that values are unverified for the user's item.
   *
   * @param p - Selected `ProductData` suggestion from Open Food Facts.
   */
  const handleSelectSuggestion = (p: ProductData) => {
    setName(p.name);
    if (p.category && UNPACKAGED_CATEGORIES.includes(p.category as UnpackagedCategory)) {
      setCategory(p.category as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(p.name));
    }

    setNutrition((prev) => ({
      ingredientsText: p.ingredientsText || prev.ingredientsText,
      energyKcal: p.nutriments.energyKcal !== null ? String(p.nutriments.energyKcal) : '',
      carbohydrates: p.nutriments.carbohydrates !== null ? String(p.nutriments.carbohydrates) : '',
      sugars: p.nutriments.sugars !== null ? String(p.nutriments.sugars) : '',
      protein: p.nutriments.protein !== null ? String(p.nutriments.protein) : '',
      fat: p.nutriments.fat !== null ? String(p.nutriments.fat) : '',
      saturatedFat: p.nutriments.saturatedFat !== null ? String(p.nutriments.saturatedFat) : '',
      sodium: p.nutriments.sodium !== null ? String(p.nutriments.sodium) : '',
      fiber: p.nutriments.fiber !== null ? String(p.nutriments.fiber) : '',
    }));

    setPreFillNote('Values pre-filled from a similar Open Food Facts product — not verified for your item.');
    setSelectedFromDropdown(true);
    setShowSuggestionsDropdown(false);
  };

  /**
   * Sends a `manual_analysis` request to `api.analyzeWithAgent` with all entered/pre-filled
   * nutrition fields and optional `rawEntryText` for backend interpretation/fallback.
   */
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
        familyMemberId: effectiveMemberIds[0] ?? null,
        memberIds: effectiveMemberIds,
        requestAlternatives: false,
        rawEntryText: rawEntryText || null,
        product: {
          name: foodName.trim(),
          brand: null,
          category: cat,
          quantity: quantityStr.trim() || null,
          ingredientsText: ingText.trim() || foodName.trim(),
          nutriments: {
            energyKcal: toOptNum(nutrition.energyKcal),
            carbohydrates: toOptNum(nutrition.carbohydrates),
            sugars: toOptNum(nutrition.sugars),
            protein: toOptNum(nutrition.protein),
            fat: toOptNum(nutrition.fat),
            saturatedFat: toOptNum(nutrition.saturatedFat),
            sodium: toOptNum(nutrition.sodium),
            salt: null,
            fiber: toOptNum(nutrition.fiber),
          },
          source: 'manual_entry',
          ...(selectedFromDropdown && !rawEntryText ? { selectedFromDropdown: true } : {}),
        },
      });
      return report;
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGuidedSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a food item name.');
      return;
    }
    try {
      const quantityStr = `${amount.trim()} ${unit}`.trim();
      const report = await executeAnalysis(name, category, quantityStr, nutrition.ingredientsText);
      onAnalysisComplete(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze manual entry.');
    }
  };

  const handleQuickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setQuickInfoNotice(null);
    const text = quickText.trim();
    if (!text) {
      setError('Please enter what you bought (e.g. "2 kg basmati rice, half a litre milk").');
      return;
    }

    setParsingQuick(true);
    try {
      const response = await api.quickParse(text);
      setReviewItems(response.items);
      setQuickOrchestrationMode(response.orchestrationMode);
      setQuickTruncated(response.truncated);
      const needsReviewCount = response.items.filter((item) => item.needsReview).length;
      setQuickStatusMessage(
        `Parsed ${response.items.length} item${response.items.length === 1 ? '' : 's'}${
          needsReviewCount > 0 ? ` (${needsReviewCount} needing review)` : ''
        }.`
      );
      if (response.items.length === 0) {
        setError('No grocery items could be detected. Try separating items with commas or "and".');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse your grocery list.');
    } finally {
      setParsingQuick(false);
    }
  };

  const handleUpdateReviewItem = (
    id: string,
    patch: Partial<{ name: string; quantityValue: string; unit: string; category: string }>
  ) => {
    setReviewItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              parsed: {
                ...item.parsed,
                ...patch,
              },
            }
          : item
      )
    );
  };

  const handleSelectReviewCandidate = (id: string, choiceValue: string) => {
    setReviewItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        if (choiceValue === 'none') {
          const restoredAlts =
            item.match.product && item.match.source !== 'none'
              ? [
                  {
                    source: item.match.source,
                    product: item.match.product,
                    confidence: item.match.confidence,
                  },
                  ...item.alternatives,
                ].slice(0, 3)
              : item.alternatives;
          return {
            ...item,
            match: { source: 'none', product: null, confidence: 0 },
            alternatives: restoredAlts,
            needsReview: true,
          };
        }

        const chosen = item.alternatives.find(
          (alt) => `${alt.source}:${alt.product.id}` === choiceValue
        );
        if (!chosen) return item;

        const remainingAlts = item.alternatives.filter(
          (alt) => `${alt.source}:${alt.product.id}` !== choiceValue
        );
        const previousAsAlt: QuickParseMatchCandidate | null =
          item.match.product && item.match.source !== 'none'
            ? {
                source: item.match.source,
                product: item.match.product,
                confidence: item.match.confidence,
              }
            : null;

        return {
          ...item,
          match: {
            source: chosen.source,
            product: chosen.product,
            confidence: chosen.confidence,
          },
          alternatives: (previousAsAlt ? [previousAsAlt, ...remainingAlts] : remainingAlts).slice(0, 3),
          needsReview: false,
        };
      })
    );
  };

  const handleRemoveReviewItem = (id: string) => {
    setReviewItems((prev) => {
      const next = prev.filter((item) => item.id !== id);
      setQuickStatusMessage(
        next.length > 0
          ? `${next.length} item${next.length === 1 ? '' : 's'} in review list.`
          : 'Review list cleared.'
      );
      return next;
    });
  };

  const handleAddReviewItem = (newName: string, quantityValue: string, newUnit: string) => {
    const cleanName = newName.trim();
    if (!cleanName) return;
    const newId = `qp-custom-${Date.now()}`;
    const inferredCat = inferCategoryFromName(cleanName);
    const customItem: QuickParseItem = {
      id: newId,
      rawText: `${quantityValue} ${newUnit} ${cleanName}`.trim(),
      parsed: {
        name: cleanName,
        englishName: cleanName,
        quantityValue: quantityValue || '1',
        unit: newUnit || 'pcs',
        category: inferredCat,
        isPackagedLikely: false,
        confidence: 0.9,
      },
      match: { source: 'none', product: null, confidence: 0 },
      alternatives: [],
      needsReview: true,
    };

    setReviewItems((prev) => [...prev, customItem]);
    setQuickStatusMessage(`Added "${cleanName}" to the review list.`);

    // Optionally enrich custom rows with local IFCT 2017 matches in the background.
    void api
      .searchIFCT(cleanName)
      .then((res) => {
        if (!res.results || res.results.length === 0) return;
        const [top, ...rest] = res.results;
        const topConfidence = Math.max(0.4, Math.min(0.95, Math.round((1 - (top.score ?? 0.25)) * 100) / 100));
        setReviewItems((prev) =>
          prev.map((entry) => {
            if (entry.id !== newId || entry.match.product !== null) return entry;
            return {
              ...entry,
              match: {
                source: top.product.source === 'prepared_dish_db' ? 'prepared_dish_db' : 'ifct_2017',
                product: top.product,
                confidence: topConfidence,
              },
              alternatives: rest.slice(0, 3).map((alt) => ({
                source: alt.product.source === 'prepared_dish_db' ? 'prepared_dish_db' : 'ifct_2017',
                product: alt.product,
                confidence: Math.max(0.35, Math.round((1 - (alt.score ?? 0.3)) * 100) / 100),
              })),
              needsReview: topConfidence < 0.65,
            };
          })
        );
      })
      .catch(() => {
        // Leave custom row as manual entry if IFCT lookup fails
      });
  };

  const handleEditReviewItemInGuided = (item: QuickParseItem) => {
    const matchedProduct = item.match.product;
    setName(item.parsed.name || matchedProduct?.name || '');
    if (
      item.parsed.category &&
      UNPACKAGED_CATEGORIES.includes(item.parsed.category as UnpackagedCategory)
    ) {
      setCategory(item.parsed.category as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(item.parsed.name));
    }

    if (item.parsed.quantityValue) {
      setAmount(item.parsed.quantityValue);
    }
    if (ALLOWED_UNITS.includes(item.parsed.unit as UnitType)) {
      setUnit(item.parsed.unit as UnitType);
    }

    if (matchedProduct?.nutriments) {
      const nut = matchedProduct.nutriments;
      setNutrition({
        ingredientsText: matchedProduct.ingredientsText || item.parsed.name,
        energyKcal: nut.energyKcal !== null && nut.energyKcal !== undefined ? String(nut.energyKcal) : '',
        carbohydrates: nut.carbohydrates !== null && nut.carbohydrates !== undefined ? String(nut.carbohydrates) : '',
        sugars: nut.sugars !== null && nut.sugars !== undefined ? String(nut.sugars) : '',
        protein: nut.protein !== null && nut.protein !== undefined ? String(nut.protein) : '',
        fat: nut.fat !== null && nut.fat !== undefined ? String(nut.fat) : '',
        saturatedFat: nut.saturatedFat !== null && nut.saturatedFat !== undefined ? String(nut.saturatedFat) : '',
        sodium: nut.sodium !== null && nut.sodium !== undefined ? String(nut.sodium) : '',
        fiber: nut.fiber !== null && nut.fiber !== undefined ? String(nut.fiber) : '',
      });
      if (item.match.source === 'ifct_2017') {
        setPreFillNote('IFCT 2017, raw, per 100 g edible portion');
      } else if (item.match.source === 'prepared_dish_db') {
        setPreFillNote('Approximate values for a prepared dish — check before analyzing.');
      } else {
        setPreFillNote('Values pre-filled from Open Food Facts — check before analyzing.');
      }
      setStep2Open(true);
      setSelectedFromDropdown(true);
    } else {
      setNutrition({
        ...EMPTY_NUTRITION_FIELDS,
        ingredientsText: item.parsed.name,
      });
      setPreFillNote(null);
      setSelectedFromDropdown(false);
    }

    setActiveTab('guided');
  };

  const handleClearReviewList = () => {
    pendingSpeechSegmentsRef.current = [];
    if (speechDebounceTimerRef.current !== null) {
      window.clearTimeout(speechDebounceTimerRef.current);
      speechDebounceTimerRef.current = null;
    }
    setQuickText('');
    setReviewItems([]);
    setQuickTruncated(false);
    setQuickStatusMessage('');
    setQuickInfoNotice(null);
    setPricesById({});
    setBulkProgress(null);
    setBulkSummary(null);
    setBulkActionError(null);
    setVoiceToast(null);
    setError(null);
  };

  const handleAnalyzeAllReviewItems = async (logPurchases: boolean) => {
    if (reviewItems.length === 0 || analyzing) return;
    setError(null);
    setQuickInfoNotice(null);
    setBulkActionError(null);
    setBulkSummary(null);
    setAnalyzing(true);
    setBulkProgress({ current: 1, total: reviewItems.length, name: reviewItems[0].parsed.name || 'Item 1' });

    try {
      const summary = await runBulkAnalyzeAndLog({
        items: reviewItems,
        memberIds: effectiveMemberIds,
        logPurchases,
        familyId: activeFamilyId,
        pricesById,
        analyzeFn: (payload) => api.analyzeWithAgent(payload),
        createPurchaseFn: logPurchases ? (payload) => api.createPurchase(payload) : undefined,
        onProgress: (current, total, currentName) => {
          setBulkProgress({ current, total, name: currentName });
        },
      });

      setBulkSummary(summary);
      if (logPurchases && summary.loggedCount > 0) {
        await onPurchaseSaved?.();
      }

      if (summary.failedCount > 0) {
        setBulkActionError(
          `${summary.failedCount} of ${reviewItems.length} item(s) failed to analyze. See per-item details below.`
        );
      }

      if (reviewItems.length === 1 && !logPurchases && summary.results[0]?.report) {
        onAnalysisComplete(summary.results[0].report);
      }
    } catch (err) {
      setBulkActionError(err instanceof Error ? err.message : 'Unable to complete bulk analysis.');
    } finally {
      setBulkProgress(null);
      setAnalyzing(false);
    }
  };

  // Click on Template item: HARD RULE - NEVER PRE-FILL NUTRITION VALUES
  const handleSelectTemplate = (template: TemplateItem) => {
    setName(template.name);
    setCategory(template.category);
    setAmount(template.defaultAmount);
    setUnit(template.defaultUnit);
    updateNutritionField('ingredientsText', template.ingredients || template.name);
    setPreFillNote(null);
    setSelectedFromDropdown(false);
    if (activeTab !== 'guided') {
      setActiveTab('guided');
    }
  };

  // Click on Recent item: HARD RULE - NEVER PRE-FILL NUTRITION VALUES
  const handleSelectRecent = (item: PurchaseRecord) => {
    setName(item.productName);
    if (item.category && UNPACKAGED_CATEGORIES.includes(item.category as UnpackagedCategory)) {
      setCategory(item.category as UnpackagedCategory);
    } else {
      setCategory(inferCategoryFromName(item.productName));
    }
    setAmount(String(item.quantity || '1'));
    updateNutritionField('ingredientsText', item.productName);
    setPreFillNote(null);
    setSelectedFromDropdown(false);
    if (activeTab !== 'guided') {
      setActiveTab('guided');
    }
  };

  return (
    <div className="space-y-6">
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

      {recentPurchases.length > 0 && (
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-2.5">
            <Clock className="w-4 h-4 text-[var(--color-primary-700)]" />
            <span className="text-xs font-semibold text-[var(--color-surface-900)]">Recently Added Items</span>
            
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
        <div className="lg:col-span-8 space-y-4">
          {activeTab === 'quick' ? (
            <QuickTextPanel
              quickText={quickText}
              displayQuickText={
                interimTranscript ? appendSpeechSegment(quickText, interimTranscript) : quickText
              }
              analyzing={analyzing}
              parsing={parsingQuick}
              error={error}
              infoNotice={quickInfoNotice}
              reviewItems={reviewItems}
              orchestrationMode={quickOrchestrationMode}
              truncated={quickTruncated}
              parseStatusMessage={quickStatusMessage}
              speechSupported={speechSupported}
              voiceMode={voiceMode}
              isListening={isListening}
              isTranscribing={isTranscribing}
              permissionDenied={permissionDenied}
              speechError={speechError}
              languageFallbackHint={languageFallbackHint}
              speechLanguage={speechLanguage}
              voiceToast={voiceToast}
              onChangeQuickText={(value) => {
                setQuickText(value);
                setError(null);
                setQuickInfoNotice(null);
              }}
              onSubmit={(e) => void handleQuickSubmit(e)}
              onChangeSpeechLanguage={(lang) => {
                clearLanguageFallbackHint();
                handleChangeSpeechLanguage(lang);
              }}
              onStartListening={() => {
                void startListening();
              }}
              onStopListening={stopListening}
              onClearAll={handleClearReviewList}
              onUndoVoiceCommand={handleUndoVoiceCommand}
              onDismissVoiceToast={() => setVoiceToast(null)}
              onUpdateItem={handleUpdateReviewItem}
              onSelectCandidate={handleSelectReviewCandidate}
              onRemoveItem={handleRemoveReviewItem}
              onAddItem={handleAddReviewItem}
              onEditInGuided={handleEditReviewItemInGuided}
              onAnalyzeAll={(logPurchases) => void handleAnalyzeAllReviewItems(logPurchases)}
              pricesById={pricesById}
              onChangeItemPrice={(id, price) =>
                setPricesById((prev) => ({ ...prev, [id]: price }))
              }
              bulkProgress={bulkProgress}
              bulkSummary={bulkSummary}
              bulkActionError={bulkActionError}
              noMemberSelected={effectiveMemberIds.length === 0}
              hasFamily={Boolean(activeFamilyId)}
              onOpenReport={onAnalysisComplete}
            />
          ) : (
            <GuidedEntryForm
              name={name}
              category={category}
              amount={amount}
              unit={unit}
              nutrition={nutrition}
              step2Open={step2Open}
              preFillNote={preFillNote}
              analyzing={analyzing}
              error={error}
              ifctSuggestions={ifctSuggestions}
              suggestions={suggestions}
              searchingSuggestions={searchingSuggestions}
              showSuggestionsDropdown={showSuggestionsDropdown}
              suggestionsBoxRef={suggestionsBoxRef}
              onNameChange={handleNameChange}
              onFocusName={() => {
                if (ifctSuggestions.length > 0 || suggestions.length > 0) setShowSuggestionsDropdown(true);
              }}
              onCloseSuggestions={() => setShowSuggestionsDropdown(false)}
              onSelectIFCT={handleSelectIFCTSuggestion}
              onSelectOFF={handleSelectSuggestion}
              onCategoryChange={setCategory}
              onAmountChange={setAmount}
              onUnitChange={setUnit}
              onNutritionChange={updateNutritionField}
              onToggleStep2={setStep2Open}
              onSubmit={(e) => void handleGuidedSubmit(e)}
            />
          )}

          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--color-surface-100)]/70 border border-[var(--color-surface-200)] text-xs text-[var(--color-surface-600)] flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-[var(--color-surface-500)] shrink-0" />
            <span>
              Manually entered items are not verified through Open Food Facts. Missing nutrients are shown as unavailable.
            </span>
          </div>
        </div>

        <TemplatesSidebar onSelectTemplate={handleSelectTemplate} />
      </div>
    </div>
  );
}
