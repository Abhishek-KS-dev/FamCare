/**
 * Interactive multi-item Review Table rendered inside `QuickTextPanel` after parsing a
 * typed or dictated grocery list. Supports inline editing of food names, quantities, and units,
 * swapping matched IFCT / Indian Dish / Open Food Facts candidates via dropdown, highlighting
 * low-confidence/unmatched `needsReview` rows, removing rows, and adding custom items.
 */
import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  Loader2,
  Plus,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AgentAnalysisReport, QuickParseItem, QuickParseMatchedSource } from '../../services/api.ts';
import type { BulkAnalyzeSummary } from './bulkAnalyzeHelpers.ts';
import { ALLOWED_UNITS } from './constants.ts';

interface QuickTextReviewTableProps {
  items: QuickParseItem[];
  orchestrationMode: 'gemini_agent' | 'deterministic_fallback';
  truncated: boolean;
  analyzing: boolean;
  statusMessage: string;
  onUpdateItem: (
    id: string,
    patch: Partial<{ name: string; quantityValue: string; unit: string; category: string }>
  ) => void;
  onSelectCandidate: (id: string, choiceValue: string) => void;
  onRemoveItem: (id: string) => void;
  onAddItem: (name: string, quantityValue: string, unit: string) => void;
  onEditInGuided: (item: QuickParseItem) => void;
  onAnalyzeAll: (logPurchases: boolean) => void;
  onClearAll: () => void;
  pricesById?: Record<string, string>;
  onChangeItemPrice?: (id: string, price: string) => void;
  bulkProgress?: { current: number; total: number; name: string } | null;
  bulkSummary?: BulkAnalyzeSummary | null;
  bulkActionError?: string | null;
  noMemberSelected?: boolean;
  hasFamily?: boolean;
  onOpenReport?: (report: AgentAnalysisReport) => void;
}

/**
 * Returns a human-readable badge label and color classes for a dataset match source.
 *
 * @param source - Dataset identifier (`ifct_2017`, `prepared_dish_db`, `open_food_facts`, or `none`).
 * @returns Label text and Tailwind badge classes using light-theme design tokens.
 */
function getSourceBadgeMeta(source: QuickParseMatchedSource): { label: string; className: string } {
  switch (source) {
    case 'ifct_2017':
      return {
        label: 'IFCT 2017',
        className: 'bg-[var(--color-primary-50)] text-[var(--color-primary-800)] border-[var(--color-primary-200)]',
      };
    case 'prepared_dish_db':
      return {
        label: 'Indian Dish',
        className: 'bg-[var(--color-accent-50)] text-[var(--color-accent-800)] border-[var(--color-accent-200)]',
      };
    case 'open_food_facts':
      return {
        label: 'Open Food Facts',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'none':
    default:
      return {
        label: 'No match · No nutrition data',
        className: 'bg-[var(--color-warning-50)] text-[var(--color-warning-800)] border-[var(--color-warning-200)]',
      };
  }
}

/**
 * Renders the editable Quick Text grocery review list/table with source/confidence badges,
 * alternative candidate selector, `+ Add item` row, and bulk analysis action buttons.
 *
 * @param props - Parsed items list, editing/matching callbacks, and bulk analyze handlers.
 * @returns JSX element containing the review table and actions.
 */
export function QuickTextReviewTable({
  items,
  orchestrationMode,
  truncated,
  analyzing,
  statusMessage,
  onUpdateItem,
  onSelectCandidate,
  onRemoveItem,
  onAddItem,
  onEditInGuided,
  onAnalyzeAll,
  onClearAll,
  pricesById = {},
  onChangeItemPrice,
  bulkProgress = null,
  bulkSummary = null,
  bulkActionError = null,
  noMemberSelected = false,
  hasFamily = true,
  onOpenReport,
}: QuickTextReviewTableProps) {
  const [newName, setNewName] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newUnit, setNewUnit] = useState('pcs');
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (bulkSummary && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [bulkSummary]);

  const reviewCount = items.filter((item) => item.needsReview).length;

  const handleAddSubmit = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    onAddItem(trimmed, newQty.trim() || '1', newUnit);
    setNewName('');
    setNewQty('1');
    setNewUnit('pcs');
  };

  return (
    <div className="mt-5 space-y-4 pb-20 sm:pb-2">
      {/* Accessible live status banner */}
      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] text-xs"
      >
        <div className="flex flex-wrap items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
          <span className="font-semibold text-[var(--color-surface-900)]">
            {statusMessage || `${items.length} item${items.length === 1 ? '' : 's'} ready to review`}
          </span>
          {reviewCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-warning-100)] text-[var(--color-warning-800)] border border-[var(--color-warning-200)]">
              <AlertTriangle className="w-3 h-3" />
              {reviewCount} need{reviewCount === 1 ? 's' : ''} review
            </span>
          )}
          <span className="text-[11px] text-[var(--color-surface-500)]">
            ({orchestrationMode === 'gemini_agent' ? 'AI + rules' : 'Deterministic rules'})
          </span>
        </div>

        <button
          type="button"
          onClick={onClearAll}
          disabled={analyzing}
          className="text-xs font-semibold text-[var(--color-surface-600)] hover:text-[var(--color-danger-700)] transition-colors cursor-pointer disabled:opacity-50"
        >
          Clear list
        </button>
      </div>

      {truncated && (
        <div className="px-3.5 py-2 rounded-xl bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] text-xs text-[var(--color-warning-800)]">
          List reached the maximum limit (30 items / 2,000 characters). Extra items were truncated.
        </div>
      )}

      {/* Desktop column header */}
      <div className="hidden md:grid md:grid-cols-12 gap-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-surface-500)]">
        <div className="col-span-4">Item</div>
        <div className="col-span-3">Quantity &amp; Unit</div>
        <div className="col-span-4">Matched Dataset &amp; Alternative</div>
        <div className="col-span-1 text-right">Actions</div>
      </div>

      {/* Review rows */}
      <div className="space-y-2.5" role="list" aria-label="Parsed grocery items">
        {items.map((item, idx) => {
          const badge = getSourceBadgeMeta(item.match.source);
          const confidencePct = Math.round(item.match.confidence * 100);
          const selectedValue = item.match.product ? `${item.match.source}:${item.match.product.id}` : 'none';

          return (
            <div
              key={item.id}
              role="listitem"
              className={`p-3 rounded-xl border transition-colors ${
                item.needsReview
                  ? 'bg-[var(--color-warning-50)]/60 border-[var(--color-warning-200)]'
                  : 'bg-white border-[var(--color-surface-200)]'
              }`}
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start md:items-center">
                {/* Item Name */}
                <div className="md:col-span-4 space-y-1">
                  <div className="flex items-center justify-between gap-2 md:hidden">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-surface-500)]">
                      Item #{idx + 1}
                    </span>
                    {item.needsReview && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--color-warning-100)] text-[var(--color-warning-800)]">
                        <AlertTriangle className="w-3 h-3" />
                        Needs review
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={item.parsed.name}
                    disabled={analyzing}
                    aria-label={`Item name ${idx + 1}`}
                    onChange={(e) => onUpdateItem(item.id, { name: e.target.value })}
                    className="input w-full py-1.5 px-2.5 text-sm font-medium"
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] text-[var(--color-surface-500)] truncate max-w-full">
                      From: &ldquo;{item.rawText}&rdquo;
                    </span>
                    {item.parsed.englishName &&
                      item.parsed.englishName.toLowerCase() !== item.parsed.name.toLowerCase() && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--color-surface-100)] text-[var(--color-surface-700)] border border-[var(--color-surface-200)]">
                          English: {item.parsed.englishName}
                        </span>
                      )}
                    {item.needsReview && (
                      <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--color-warning-100)] text-[var(--color-warning-800)]">
                        Low confidence · Review
                      </span>
                    )}
                  </div>
                </div>

                {/* Quantity & Unit */}
                <div className="md:col-span-3 flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={item.parsed.quantityValue}
                    disabled={analyzing}
                    aria-label={`Quantity for ${item.parsed.name || `item ${idx + 1}`}`}
                    onChange={(e) => onUpdateItem(item.id, { quantityValue: e.target.value })}
                    className="input w-20 py-1.5 px-2.5 text-sm"
                  />
                  <select
                    value={ALLOWED_UNITS.includes(item.parsed.unit as (typeof ALLOWED_UNITS)[number]) ? item.parsed.unit : 'pcs'}
                    disabled={analyzing}
                    aria-label={`Unit for ${item.parsed.name || `item ${idx + 1}`}`}
                    onChange={(e) => onUpdateItem(item.id, { unit: e.target.value })}
                    className="input flex-1 min-w-[76px] py-1.5 px-2 text-sm"
                  >
                    {ALLOWED_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  {onChangeItemPrice && (
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={pricesById[item.id] ?? ''}
                      disabled={analyzing}
                      placeholder="Price"
                      aria-label={`Optional price for ${item.parsed.name || `item ${idx + 1}`}`}
                      onChange={(e) => onChangeItemPrice(item.id, e.target.value)}
                      className="input w-20 py-1.5 px-2 text-xs font-mono tabular-nums"
                    />
                  )}
                </div>

                {/* Dataset Match & Swap Alternative */}
                <div className="md:col-span-4 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    {item.match.product && (
                      <span className="text-[11px] font-medium text-[var(--color-surface-600)]">
                        {confidencePct}% match
                      </span>
                    )}
                  </div>

                  {item.match.product ? (
                    <p className="text-xs font-medium text-[var(--color-surface-800)] truncate" title={item.match.product.name}>
                      {item.match.product.name}
                      {item.match.product.brand &&
                      item.match.product.brand !== 'IFCT 2017' &&
                      item.match.product.brand !== 'Indian dishes dataset'
                        ? ` · ${item.match.product.brand}`
                        : ''}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[var(--color-surface-500)]">
                      No nutrition data — analyzed by food name &amp; category only
                    </p>
                  )}

                  {(item.alternatives.length > 0 || item.match.product !== null) && (
                    <select
                      value={selectedValue}
                      disabled={analyzing}
                      aria-label={`Select dataset match for ${item.parsed.name || `item ${idx + 1}`}`}
                      onChange={(e) => onSelectCandidate(item.id, e.target.value)}
                      className="input w-full py-1 px-2 text-xs"
                    >
                      {item.match.product && (
                        <option value={selectedValue}>
                          Keep: {item.match.product.name} ({confidencePct}%)
                        </option>
                      )}
                      {item.alternatives.map((alt) => {
                        const val = `${alt.source}:${alt.product.id}`;
                        const altBadge = getSourceBadgeMeta(alt.source).label;
                        return (
                          <option key={val} value={val}>
                            Swap: {alt.product.name} ({altBadge} · {Math.round(alt.confidence * 100)}%)
                          </option>
                        );
                      })}
                      <option value="none">Use manual entry (no dataset nutrition)</option>
                    </select>
                  )}
                </div>

                {/* Row Actions */}
                <div className="md:col-span-1 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => onEditInGuided(item)}
                    disabled={analyzing}
                    title="Open in Guided form"
                    aria-label={`Edit ${item.parsed.name || `item ${idx + 1}`} in Guided form`}
                    className="p-1.5 rounded-lg text-[var(--color-surface-600)] hover:text-[var(--color-primary-700)] hover:bg-[var(--color-primary-50)] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    disabled={analyzing}
                    title="Remove item"
                    aria-label={`Remove ${item.parsed.name || `item ${idx + 1}`}`}
                    className="p-1.5 rounded-lg text-[var(--color-surface-500)] hover:text-[var(--color-danger-700)] hover:bg-[var(--color-danger-50)] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Item Inline Row */}
      <div className="p-3 rounded-xl border border-dashed border-[var(--color-surface-300)] bg-[var(--color-surface-50)]/70">
        <p className="text-[11px] font-semibold text-[var(--color-surface-600)] mb-2">Add another item</p>
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
          <input
            type="text"
            value={newName}
            disabled={analyzing}
            placeholder="e.g. Fresh Coriander"
            aria-label="New item name"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSubmit();
              }
            }}
            className="input flex-1 py-1.5 px-2.5 text-sm"
          />
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="any"
              min="0"
              value={newQty}
              disabled={analyzing}
              aria-label="New item quantity"
              onChange={(e) => setNewQty(e.target.value)}
              className="input w-20 py-1.5 px-2.5 text-sm"
            />
            <select
              value={newUnit}
              disabled={analyzing}
              aria-label="New item unit"
              onChange={(e) => setNewUnit(e.target.value)}
              className="input w-24 py-1.5 px-2 text-sm"
            >
              {ALLOWED_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddSubmit}
              disabled={analyzing || !newName.trim()}
              aria-label="Add item to review list"
              className="btn-secondary py-1.5 px-3 text-xs shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add item</span>
            </button>
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="space-y-3 pt-2 border-t border-[var(--color-surface-200)]">
        {noMemberSelected && (
          <p className="text-xs font-medium text-[var(--color-surface-600)] bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] rounded-xl px-3 py-2">
            No family member selected — showing general nutrition only (purchases log as Shared Household).
          </p>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[var(--color-surface-500)]">
            Unmatched items stay labeled as having no dataset nutrition data. Empty prices log as 0.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={() => onAnalyzeAll(false)}
              disabled={analyzing || items.length === 0}
              className="btn-primary text-xs py-2.5 px-4 min-h-[44px] w-full sm:w-auto justify-center"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{analyzing ? 'Analyzing...' : `Analyze all (${items.length})`}</span>
            </button>
            <button
              type="button"
              onClick={() => onAnalyzeAll(true)}
              disabled={analyzing || items.length === 0 || !hasFamily}
              className="btn-secondary text-xs py-2.5 px-4 min-h-[44px] w-full sm:w-auto justify-center"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShoppingBag className="w-3.5 h-3.5" />
              )}
              <span>Analyze + log purchases</span>
            </button>
          </div>
        </div>

        {/* Live Progress Indicator */}
        {bulkProgress && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] text-xs text-[var(--color-primary-900)] font-medium"
          >
            <Loader2 className="w-4 h-4 animate-spin text-[var(--color-primary-700)] shrink-0" />
            <span>
              Analyzing {bulkProgress.current} of {bulkProgress.total}: {bulkProgress.name}...
            </span>
          </div>
        )}

        {/* Error Summary Near Buttons */}
        {bulkActionError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{bulkActionError}</span>
          </div>
        )}

        {/* Bulk Results List */}
        {bulkSummary && (
          <div ref={resultsRef} className="space-y-2.5 pt-1" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] text-xs text-[var(--color-success-900)]">
              <span className="font-semibold">
                Analyzed {bulkSummary.succeededCount} of {bulkSummary.results.length} item(s)
                {bulkSummary.generalNutritionOnly ? ' (general nutrition mode)' : ''}
              </span>
              {bulkSummary.loggedCount > 0 && (
                <span className="badge badge-success text-[11px] font-bold">
                  Logged {bulkSummary.loggedCount} purchase{bulkSummary.loggedCount === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <div className="space-y-2">
              {bulkSummary.results.map((res) => {
                const status = res.report?.familyCompatibility?.status;
                return (
                  <div
                    key={res.itemId}
                    className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                      !res.ok
                        ? 'bg-[var(--color-danger-50)] border-[var(--color-danger-200)]'
                        : status === 'CONFLICT'
                          ? 'bg-[var(--color-danger-50)]/60 border-[var(--color-danger-200)]'
                          : 'bg-white border-[var(--color-surface-200)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {!res.ok || status === 'CONFLICT' ? (
                          <ShieldAlert className="w-4 h-4 text-[var(--color-danger-700)] shrink-0" />
                        ) : status === 'CAUTION_INCOMPLETE_DATA' ? (
                          <AlertTriangle className="w-4 h-4 text-[var(--color-warning-700)] shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-[var(--color-success-700)] shrink-0" />
                        )}
                        <span className="font-bold text-[var(--color-surface-900)] truncate">
                          {res.displayName}
                        </span>
                        {res.quantityLabel && (
                          <span className="text-[11px] text-[var(--color-surface-500)]">
                            ({res.quantityLabel})
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {res.purchaseLogged && (
                          <span className="badge badge-success text-[10px]">Purchase logged</span>
                        )}
                        {res.purchaseError && (
                          <span className="badge badge-danger text-[10px]">
                            Purchase error: {res.purchaseError}
                          </span>
                        )}
                        {res.report && onOpenReport && (
                          <button
                            type="button"
                            onClick={() => onOpenReport(res.report!)}
                            className="text-[11px] font-semibold text-[var(--color-primary-700)] hover:underline cursor-pointer"
                          >
                            View report
                          </button>
                        )}
                      </div>
                    </div>

                    {res.error ? (
                      <p className="text-[11px] text-[var(--color-danger-700)]">{res.error}</p>
                    ) : (
                      res.report?.agentSummary && (
                        <p className="text-[11px] text-[var(--color-surface-700)] leading-relaxed">
                          {res.report.agentSummary}
                        </p>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
