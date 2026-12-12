/**
 * Alternative Product Recommendations screen. Queries Open Food Facts via `api.getAlternatives`
 * to find healthier, allergy-safe swaps for the currently analyzed product, showing exclusion
 * counts (allergy conflicts vs. not healthier) and ranked candidate cards.
 */
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  RefreshCw,
  Scale,
  ScanBarcode,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  type AgentAnalysisReport,
  type AlternativeRecommendation,
  type AlternativeSearchResult,
  type FamilyMemberRecord,
  type ProductData,
} from '../services/api.ts';
import {
  formatEmptyAlternativesReason,
  shouldAutoLoadAlternatives,
} from '../utils/alternativesHelpers.ts';
import type { NavSection } from './OverviewSection.tsx';
import { ProductThumbnail } from './ProductThumbnail.tsx';

interface AlternativesSectionProps {
  report: AgentAnalysisReport | null;
  selectedMember: FamilyMemberRecord | null;
  selectedMembers?: FamilyMemberRecord[];
  selectedMemberIds?: string[];
  onUpdateAlternatives: (alternatives: AlternativeSearchResult) => void;
  onAddToComparison: (product: ProductData) => void;
  onInspectBarcode: (barcode: string) => Promise<void>;
  onNavigate: (section: NavSection) => void;
}

/**
 * Displays healthier Open Food Facts alternative recommendations for `report.product`,
 * telemetry counts for excluded candidates, a category refinement search bar, and
 * error/empty states. Depends on `api.getAlternatives`, `report`, and `selectedMember` from `App.tsx`.
 *
 * @param props - Current `report`, `selectedMember`, and callbacks to inspect, compare, or navigate.
 * @returns JSX element for the Alternatives view.
 */
export function AlternativesSection({
  report,
  selectedMember,
  selectedMembers,
  selectedMemberIds,
  onUpdateAlternatives,
  onAddToComparison,
  onInspectBarcode,
  onNavigate,
}: AlternativesSectionProps) {
  const [customQuery, setCustomQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoLoadedKeyRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const baseProduct = report?.product ?? null;
  const alternatives = report?.alternatives ?? null;
  const effectiveMembers =
    selectedMembers && selectedMembers.length > 0
      ? selectedMembers
      : selectedMember
        ? [selectedMember]
        : [];
  const effectiveMemberIds =
    selectedMemberIds !== undefined
      ? selectedMemberIds
      : effectiveMembers.map((m) => m.id);

  /**
   * Calls `api.getAlternatives` for `baseProduct` and the active family member(s), updating
   * the parent report's alternatives state or surfacing a search error.
   *
   * @param queryOverride - Optional refined search phrase entered by the user.
   * @param opts - Optional relaxation flags (`relaxHealthComparison`, `ignoreProfileFilters`).
   * @returns Promise resolving after recommendations or errors are updated.
   */
  const fetchAlternatives = async (
    queryOverride?: string,
    opts?: { relaxHealthComparison?: boolean; ignoreProfileFilters?: boolean }
  ) => {
    if (!baseProduct) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.getAlternatives({
        product: baseProduct,
        familyMemberId: effectiveMemberIds[0] ?? null,
        memberIds: effectiveMemberIds,
        query: queryOverride?.trim() || undefined,
        relaxHealthComparison: opts?.relaxHealthComparison,
        ignoreProfileFilters: opts?.ignoreProfileFilters,
      });
      if (res.error && res.alternatives.recommendations.length === 0) {
        setError(res.error);
      }
      onUpdateAlternatives(res.alternatives);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search alternatives.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!report || !baseProduct) return;
    const reportKey = `${report.timestamp}|${baseProduct.id}|${baseProduct.name}`;
    if (autoLoadedKeyRef.current === reportKey) return;
    if (shouldAutoLoadAlternatives(report) && !loading) {
      autoLoadedKeyRef.current = reportKey;
      void fetchAlternatives();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, baseProduct?.id, baseProduct?.name]);

  /**
   * Submits the refined search query form to re-query Open Food Facts alternatives.
   *
   * @param e - Form submission event.
   * @returns Nothing; triggers `fetchAlternatives(customQuery)`.
   */
  const handleRefineSearch = (e: FormEvent) => {
    e.preventDefault();
    void fetchAlternatives(customQuery);
  };

  /**
   * Converts an `AlternativeRecommendation` item into a `ProductData` object so it can
   * be added to the side-by-side Comparison queue.
   *
   * @param alt - Ranked alternative item returned by the backend.
   * @returns Normalized `ProductData` representation.
   */
  const toProductData = (alt: AlternativeRecommendation): ProductData => ({
    id: alt.barcode ? `off-${alt.barcode}` : `alt-${alt.name}`,
    barcode: alt.barcode,
    name: alt.name,
    brand: alt.brand,
    category: alt.category,
    categoriesTags: alt.category ? [alt.category.toLowerCase()] : [],
    ingredientsText: alt.ingredientsText,
    allergensTags: [],
    additivesTags: [],
    nutriScore: alt.nutriScore,
    imageUrl: alt.imageUrl,
    quantity: null,
    nutriments: alt.nutriments,
    source: 'open_food_facts',
    missingFields: alt.missingDataWarnings,
    offUrl: alt.offUrl,
  });

  if (!baseProduct) {
    return (
      <div className="card p-10 text-center max-w-2xl mx-auto space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-[var(--color-primary-50)] text-[var(--color-primary-700)] border border-[var(--color-primary-100)] flex items-center justify-center mx-auto">
          <Search className="w-7 h-7" strokeWidth={1.75} />
        </div>
        <h1 className="font-display text-xl font-bold text-[var(--color-surface-900)]">
          Smart Alternative Recommendations
        </h1>
        <p className="text-sm text-[var(--color-surface-600)]">
          Analyze a food product first to discover Open Food Facts alternatives filtered deterministically against your selected family member&apos;s allergies and dietary restrictions.
        </p>
        <button type="button" onClick={() => onNavigate('scan')} className="btn-primary">
          <ScanBarcode className="w-4 h-4" />
          <span>Scan a Product First</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
            Food Intelligence · Open Food Facts Live Filtering
          </p>
          <h1 className="section-title">Alternative Product Recommendations</h1>
          <p className="mt-1 text-sm text-[var(--color-surface-600)]">
            Alternatives for <span className="font-semibold text-[var(--color-surface-900)]">{baseProduct.name}</span>
            {effectiveMembers.length > 1
              ? ` · Filtered for ${effectiveMembers.length} members (${effectiveMembers.map((m) => m.name).join(', ')})`
              : effectiveMembers.length === 1
                ? ` · Filtered for ${effectiveMembers[0].name}`
                : ' · General nutritional comparison'}
          </p>
        </div>

        <form onSubmit={handleRefineSearch} className="flex items-center gap-2">
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Refine alternative search category"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder="Refine category (e.g. oat biscuits)"
            className="input py-2 text-xs w-full sm:w-56"
          />
          <button
            type="submit"
            disabled={loading}
            className="btn-primary text-xs py-2 px-4 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>{alternatives ? 'Search Again' : 'Find Alternatives'}</span>
          </button>
        </form>
      </div>

      {/* Mandatory Safety Disclaimer */}
      <div className="card bg-[var(--color-warning-50)] border-[var(--color-warning-200)] p-4 text-xs text-[var(--color-warning-800)] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-warning-600)]" />
        <p className="leading-relaxed">
          <span className="font-bold">Safety Reminder:</span> Alternatives are retrieved live from Open Food Facts and screened using deterministic rules. Products with conflicting ingredients are excluded, and items missing ingredient listings are explicitly flagged. Always check physical packaging.
        </p>
      </div>

      {/* Telemetry / Exclusion Breakdown Strip */}
      {alternatives && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="card p-3.5">
            <p className="text-[11px] font-semibold text-[var(--color-surface-500)]">Query Used</p>
            <p className="mt-1 text-xs font-bold text-[var(--color-surface-900)] truncate" title={alternatives.queryUsed}>
              {alternatives.queryUsed || 'Category search'}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-semibold text-[var(--color-surface-500)]">Candidates Evaluated</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--color-surface-900)]">
              {alternatives.candidatesEvaluated}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-semibold text-[var(--color-surface-500)]">Excluded (Allergy/Diet)</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--color-danger-700)]">
              {alternatives.excludedDueToConflict}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-semibold text-[var(--color-surface-500)]">Excluded (Not Healthier)</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--color-warning-700)]">
              {alternatives.excludedNotHealthier ?? 0}
            </p>
          </div>
          <div className="card p-3.5 col-span-2 sm:col-span-1">
            <p className="text-[11px] font-semibold text-[var(--color-surface-500)]">Missing Ingredients</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--color-surface-700)]">
              {alternatives.flaggedIncompleteIngredients}
            </p>
          </div>
        </div>
      )}

      {/* Distinct Error State */}
      {error && (
        <div role="alert" className="card bg-[var(--color-danger-50)] border-[var(--color-danger-200)] p-4 text-xs text-[var(--color-danger-700)] space-y-1">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4 text-[var(--color-danger-600)]" />
            <span>Search Error</span>
          </div>
          <p className="text-[11px] leading-relaxed">{error}</p>
        </div>
      )}

      {!alternatives ? (
        <div className="card p-8 text-center space-y-3">
          {loading ? (
            <div className="flex flex-col items-center gap-2.5 py-4">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--color-primary-700)]" />
              <p className="text-sm font-semibold text-[var(--color-surface-900)]">
                Searching for safer alternatives...
              </p>
              <p className="text-xs text-[var(--color-surface-500)]">
                Checking Open Food Facts and local Indian food datasets.
              </p>
            </div>
          ) : (
            <>
              <p className="text-sm text-[var(--color-surface-600)]">
                The Food Intelligence Agent did not automatically run an alternative search for this product. You can search Open Food Facts for healthier alternatives now.
              </p>
              <button
                type="button"
                onClick={() => void fetchAlternatives()}
                disabled={loading}
                className="btn-primary text-xs py-2.5 px-4"
              >
                <Search className="w-4 h-4" />
                <span>Search Open Food Facts Alternatives</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {alternatives.profileScreeningSkipped && (
            <div
              role="alert"
              className="card bg-[var(--color-danger-50)] border-[var(--color-danger-200)] p-4 text-xs text-[var(--color-danger-800)] flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-danger-600)]" />
              <p className="leading-relaxed">
                <span className="font-bold">Not screened against the profile:</span>{' '}
                These results are shown for general comparison only. Allergy and dietary profile filters were bypassed — check physical packaging carefully before purchase.
              </p>
            </div>
          )}

          {alternatives.healthComparisonRelaxed && !alternatives.profileScreeningSkipped && (
            <div className="card bg-[var(--color-accent-50)] border-[var(--color-accent-200)] p-3.5 text-xs text-[var(--color-accent-900)] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-accent-700)]" />
              <p>
                <span className="font-bold">Health comparison relaxed:</span>{' '}
                Candidates that did not beat the original item on key nutrients are included below. Allergy and dietary conflict exclusions remain strictly active.
              </p>
            </div>
          )}

          {alternatives.recommendations.length === 0 ? (
            <div className="card p-8 text-center space-y-4">
              <div className="w-11 h-11 rounded-2xl bg-[var(--color-warning-50)] text-[var(--color-warning-700)] border border-[var(--color-warning-200)] flex items-center justify-center mx-auto">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--color-surface-900)]">
                  No healthier alternatives found
                </h3>
                <p className="text-xs text-[var(--color-surface-600)] max-w-lg mx-auto leading-relaxed">
                  {formatEmptyAlternativesReason(alternatives)}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {alternatives.excludedNotHealthier > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void fetchAlternatives(customQuery, { relaxHealthComparison: true })}
                    className="btn-primary text-xs py-2 px-3.5"
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    <span>Relax health comparison</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => searchInputRef.current?.focus()}
                  className="btn-secondary text-xs py-2 px-3.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Search with a different keyword</span>
                </button>
                {effectiveMemberIds.length > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void fetchAlternatives(customQuery, { ignoreProfileFilters: true })}
                    className="btn-secondary text-xs py-2 px-3.5"
                  >
                    <span>Search without profile filters (general comparison)</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {alternatives.recommendations.map((alt, idx) => (
                <div key={`${alt.barcode || alt.name}-${idx}`} className="card-hover p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <div className="flex items-start gap-4">
                      <ProductThumbnail src={alt.imageUrl} alt={alt.name} size="md" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="text-xs flex flex-wrap items-center gap-1.5">
                          <span className="badge badge-primary font-mono tabular-nums">Rank #{idx + 1}</span>
                          {alt.nutriScore && (
                            <span className="badge badge-accent font-bold">Nutri-Score {alt.nutriScore}</span>
                          )}
                          {alt.barcode && (
                            <span className="badge font-mono tabular-nums text-[11px]">{alt.barcode}</span>
                          )}
                        </div>

                        <h3 className="font-display text-base font-bold text-[var(--color-surface-900)] leading-snug">
                          {alt.name}
                        </h3>
                        <p className="text-xs text-[var(--color-surface-500)]">
                          {alt.brand || 'Brand unavailable'}
                          {alt.category ? ` · ${alt.category}` : ''}
                        </p>
                      </div>
                    </div>

                    {/* Compatibility Note */}
                    <div className="space-y-1.5">
                      {alternatives.profileScreeningSkipped && (
                        <span className="badge badge-danger text-[10px]">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Not screened against the profile</span>
                        </span>
                      )}
                      {!alternatives.profileScreeningSkipped &&
                        typeof alt.totalMembersChecked === 'number' &&
                        alt.totalMembersChecked > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`badge text-[10px] ${
                              (alt.compatibleMemberCount ?? 0) < alt.totalMembersChecked
                                ? 'badge-warning'
                                : 'badge-success'
                            }`}
                          >
                            {(alt.compatibleMemberCount ?? 0) < alt.totalMembersChecked ? (
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                            ) : (
                              <ShieldCheck className="w-3 h-3 shrink-0" />
                            )}
                            <span>
                              Safe for {alt.compatibleMemberCount ?? 0} of {alt.totalMembersChecked} selected members
                            </span>
                          </span>
                          {alt.conflictingMemberNames && alt.conflictingMemberNames.length > 0 && (
                            <span className="text-[11px] font-medium text-[var(--color-danger-700)]">
                              Conflicts with: {alt.conflictingMemberNames.join(', ')}
                            </span>
                          )}
                        </div>
                      )}
                      <p
                        className={`text-xs flex items-start gap-1.5 font-medium ${
                          alt.ingredientsAvailable ? 'text-[var(--color-success-700)]' : 'text-[var(--color-warning-700)]'
                        }`}
                      >
                        {alt.ingredientsAvailable ? (
                          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        )}
                        <span>{alt.compatibilityNote}</span>
                      </p>
                    </div>

                    {/* Nutritional Comparison Row */}
                    <div className="grid grid-cols-4 gap-2 py-2.5 px-2 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] text-center">
                      <div>
                        <p className="text-[11px] text-[var(--color-surface-500)]">Energy</p>
                        <p className="font-mono tabular-nums text-xs font-bold text-[var(--color-surface-900)]">
                          {alt.nutriments.energyKcal !== null ? `${alt.nutriments.energyKcal} kcal` : 'N/A'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--color-surface-500)]">Sugar</p>
                        <p className="font-mono tabular-nums text-xs font-bold text-[var(--color-surface-900)]">
                          {alt.nutriments.sugars !== null ? `${alt.nutriments.sugars}g` : 'N/A'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--color-surface-500)]">Protein</p>
                        <p className="font-mono tabular-nums text-xs font-bold text-[var(--color-surface-900)]">
                          {alt.nutriments.protein !== null ? `${alt.nutriments.protein}g` : 'N/A'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--color-surface-500)]">Sodium</p>
                        <p className="font-mono tabular-nums text-xs font-bold text-[var(--color-surface-900)]">
                          {alt.nutriments.sodium !== null ? `${alt.nutriments.sodium}g` : 'N/A'}
                        </p>
                      </div>
                    </div>

                    {/* Reasons for Recommendation */}
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-[var(--color-surface-900)]">Why this alternative was ranked</p>
                      <ul className="list-disc pl-4 text-xs text-[var(--color-surface-600)] space-y-0.5">
                        {alt.reasons.map((r, rIdx) => (
                          <li key={rIdx}>{r}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Ingredients Snippet */}
                    <div className="text-xs">
                      <span className="font-semibold text-[var(--color-surface-900)]">Ingredients: </span>
                      <span className="text-[var(--color-surface-600)]">
                        {alt.ingredientsText
                          ? alt.ingredientsText.slice(0, 220) + (alt.ingredientsText.length > 220 ? '…' : '')
                          : 'Unavailable in Open Food Facts'}
                      </span>
                    </div>

                    {/* Missing Data Warnings */}
                    {alt.missingDataWarnings.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] text-[11px] text-[var(--color-warning-800)] space-y-0.5">
                        {alt.missingDataWarnings.map((w, wIdx) => (
                          <p key={wIdx}>• {w}</p>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Card Footer Actions */}
                  <div className="pt-3 border-t border-[var(--color-surface-100)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {alt.barcode && (
                        <button
                          type="button"
                          onClick={() => void onInspectBarcode(alt.barcode!)}
                          className="btn-primary text-xs py-1.5 px-3"
                        >
                          Full Analysis
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onAddToComparison(toProductData(alt));
                          onNavigate('compare');
                        }}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <Scale className="w-3.5 h-3.5 text-[var(--color-surface-600)]" />
                        <span>Compare</span>
                      </button>
                    </div>
                    {alt.offUrl && (
                      <a
                        href={alt.offUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-surface-500)] hover:text-[var(--color-primary-700)]"
                      >
                        <span>Open Food Facts</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
