/**
 * Food Analysis Report screen showing the color-coded family compatibility verdict card,
 * product summary, inline purchase recorder, plain-language warning explanations,
 * traffic-light nutrient bars + Chart.js macro graph, ingredients/allergens, and collapsible
 * Agent Execution Trace. Triggered after analysis completes in `App.tsx`.
 */
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  ExternalLink,
  FileSearch,
  Info,
  Scale,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  api,
  type AgentAnalysisReport,
  type FamilyMemberRecord,
  type NutrientObservation,
  type ProductData,
} from '../services/api.ts';
import { formatCurrency, formatSourceLabel } from '../utils/format.ts';
import type { NavSection } from './OverviewSection.tsx';
import { ProductThumbnail } from './ProductThumbnail.tsx';

interface FoodAnalysisSectionProps {
  report: AgentAnalysisReport | null;
  activeFamilyId: string;
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  currency: string;
  onNavigate: (section: NavSection) => void;
  onAddToComparison: (product: ProductData) => void;
  onPurchaseSaved: () => Promise<void>;
  onReanalyzeForMember: (product: ProductData) => Promise<void>;
}

/**
 * Translates technical missing-data or verification warning strings into a short,
 * plain-language explanation of what the warning means for the user.
 *
 * @param warning - Warning string from `report.missingInformationWarnings`.
 * @returns One-sentence explanation in everyday language.
 */
function explainWarningPlainly(warning: string): string {
  const lower = warning.toLowerCase();
  if (lower.includes('not verified through open food facts') || lower.includes('manual')) {
    return 'What this means: Values were typed manually or estimated from a reference table rather than scanned from a brand barcode.';
  }
  if (lower.includes('ingredient') && (lower.includes('missing') || lower.includes('unavailable'))) {
    return 'What this means: Without a full ingredient list, allergen checks could miss hidden triggers—please check the physical label.';
  }
  if (lower.includes('nutrition') || lower.includes('nutrients') || lower.includes('missing')) {
    return 'What this means: Some nutrition numbers are not listed on file, so those bars remain marked unavailable instead of guessed.';
  }
  if (lower.includes('ocr') || lower.includes('verified')) {
    return 'What this means: Camera-read text can have typos—double-check the packaging before relying on it.';
  }
  return 'What this means: Confirm physical packaging details before serving to anyone with severe allergies.';
}

/**
 * Computes a 0–100% bar fill width for a per-100g nutrient value so traffic-light meters
 * stay proportional across energy, sugars, fats, sodium, protein, and fiber.
 *
 * @param obs - Evaluated `NutrientObservation` entry.
 * @returns Percentage width (`0` to `100`) for the meter bar.
 */
function getTrafficLightPercent(obs: NutrientObservation): number {
  if (obs.level === 'unavailable' || obs.value === null) return 0;
  const n = obs.nutrient.toLowerCase();
  // Reference scale for visual bar width (capped at 100%)
  if (n.includes('energy') || n.includes('calorie')) return Math.min(100, Math.round((obs.value / 600) * 100));
  if (n.includes('sugar')) return Math.min(100, Math.round((obs.value / 30) * 100));
  if (n.includes('saturated')) return Math.min(100, Math.round((obs.value / 10) * 100));
  if (n.includes('fat')) return Math.min(100, Math.round((obs.value / 30) * 100));
  if (n.includes('carb')) return Math.min(100, Math.round((obs.value / 70) * 100));
  if (n.includes('sodium')) return Math.min(100, Math.round((obs.value / 1.5) * 100));
  if (n.includes('protein')) return Math.min(100, Math.round((obs.value / 25) * 100));
  if (n.includes('fiber')) return Math.min(100, Math.round((obs.value / 12) * 100));
  return obs.level === 'high' ? 85 : obs.level === 'moderate' ? 55 : 25;
}

/**
 * Displays the complete Food Intelligence Agent report for a scanned, OCR-verified, or
 * manually entered food item, with options to save the purchase (`api.createPurchase`),
 * add to product comparison, or re-run screening for a newly selected family member.
 *
 * @param props - Latest `report`, household/member context, currency, and navigation/save callbacks.
 * @returns JSX element for the Food Analysis view.
 */
export function FoodAnalysisSection({
  report,
  activeFamilyId,
  members,
  selectedMember,
  currency,
  onNavigate,
  onAddToComparison,
  onPurchaseSaved,
  onReanalyzeForMember,
}: FoodAnalysisSectionProps) {
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [purchaseMemberId, setPurchaseMemberId] = useState<string>(selectedMember?.id || '');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [purchaseNotice, setPurchaseNotice] = useState<string | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [addedToCompare, setAddedToCompare] = useState(false);

  if (!report) {
    return (
      <div className="card p-10 text-center max-w-2xl mx-auto space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-[var(--color-primary-50)] text-[var(--color-primary-700)] border border-[var(--color-primary-100)] flex items-center justify-center mx-auto">
          <ScanBarcode className="w-7 h-7" strokeWidth={1.75} />
        </div>
        <h1 className="font-display text-xl font-bold text-[var(--color-surface-900)]">
          No Food Analysis Report Yet
        </h1>
        <p className="text-sm text-[var(--color-surface-600)]">
          Scan a packaged product barcode via Open Food Facts, extract a package label via OCR, or log an unpackaged food item manually to run the central Food Intelligence Agent.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button type="button" onClick={() => onNavigate('scan')} className="btn-primary">
            Scan Barcode
          </button>
          <button type="button" onClick={() => onNavigate('ocr')} className="btn-secondary">
            OCR Label Scanner
          </button>
          <button type="button" onClick={() => onNavigate('manual')} className="btn-secondary">
            Manual Food Entry
          </button>
        </div>
      </div>
    );
  }

  if (!report.productFound || !report.product) {
    return (
      <div className="space-y-6">
        <div className="card border-[var(--color-warning-200)] bg-[var(--color-warning-50)]/40 p-8 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[var(--color-warning-100)] text-[var(--color-warning-700)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-xl font-bold text-[var(--color-surface-900)]">
                Product Unavailable in Open Food Facts
              </h1>
              <p className="text-sm text-[var(--color-surface-700)]">{report.agentSummary}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('ocr')}
                  className="btn-primary text-xs py-2 px-4"
                >
                  <FileSearch className="w-4 h-4" />
                  <span>Scan Package Label with OCR</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('manual')}
                  className="btn-secondary text-xs py-2 px-4"
                >
                  Manual Food Entry
                </button>
              </div>
            </div>
          </div>
        </div>
        <ExecutionTraceCard report={report} />
      </div>
    );
  }

  const product = report.product;
  const compat = report.familyCompatibility;
  const ing = report.ingredientAnalysis;
  const nut = report.nutritionalAnalysis;

  const macroLabels = ['Carbs', 'Sugars', 'Protein', 'Total Fat', 'Sat. Fat', 'Fiber'];
  const macroValues = [
    product.nutriments.carbohydrates ?? 0,
    product.nutriments.sugars ?? 0,
    product.nutriments.protein ?? 0,
    product.nutriments.fat ?? 0,
    product.nutriments.saturatedFat ?? 0,
    product.nutriments.fiber ?? 0,
  ];
  const hasMacroValues = [
    product.nutriments.carbohydrates,
    product.nutriments.sugars,
    product.nutriments.protein,
    product.nutriments.fat,
    product.nutriments.saturatedFat,
    product.nutriments.fiber,
  ].some((v) => v !== null);

  /**
   * Validates quantity and unit price inputs, saves the analyzed food to the household
   * purchase ledger via `api.createPurchase`, and refreshes workspace data via `onPurchaseSaved`.
   *
   * @param e - Inline purchase form submission event.
   * @returns Promise resolving after the purchase is saved or validation/API errors are shown.
   */
  const handleSavePurchase = async (e: FormEvent) => {
    e.preventDefault();
    setPurchaseError(null);
    setPurchaseNotice(null);

    const qty = Number(quantity);
    const price = Number(unitPrice);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      setPurchaseError('Enter a valid quantity (> 0) and unit price (>= 0).');
      return;
    }

    setSavingPurchase(true);
    try {
      await api.createPurchase({
        familyId: activeFamilyId,
        familyMemberId: purchaseMemberId || selectedMember?.id || null,
        barcode: product.barcode,
        productName: product.name,
        brand: product.brand,
        category: product.category || 'Uncategorized',
        source: product.source,
        quantity: qty,
        unitPrice: price,
        nutriScore: product.nutriScore,
      });
      await onPurchaseSaved();
      setPurchaseNotice(
        `Saved ${qty} × ${product.name} (${formatCurrency(qty * price, currency)}) to Purchase History.`
      );
      setShowPurchaseForm(false);
      setUnitPrice('');
    } catch (err) {
      setPurchaseError(err instanceof Error ? err.message : 'Unable to save purchase.');
    } finally {
      setSavingPurchase(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Color-Coded Family Compatibility Verdict Card */}
      {compat ? (
        <div
          className={`rounded-2xl border-2 p-6 space-y-4 shadow-card ${
            compat.status === 'CONFLICT'
              ? 'bg-[var(--color-danger-50)] border-[var(--color-danger-200)]'
              : compat.status === 'CAUTION_INCOMPLETE_DATA'
                ? 'bg-[var(--color-warning-50)] border-[var(--color-warning-200)]'
                : 'bg-[var(--color-success-50)] border-[var(--color-success-200)]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  compat.status === 'CONFLICT'
                    ? 'bg-[var(--color-danger-100)] text-[var(--color-danger-700)]'
                    : compat.status === 'CAUTION_INCOMPLETE_DATA'
                      ? 'bg-[var(--color-warning-100)] text-[var(--color-warning-700)]'
                      : 'bg-[var(--color-success-100)] text-[var(--color-success-700)]'
                }`}
              >
                {compat.status === 'CONFLICT' ? (
                  <ShieldAlert className="w-6 h-6" />
                ) : compat.status === 'CAUTION_INCOMPLETE_DATA' ? (
                  <AlertTriangle className="w-6 h-6" />
                ) : (
                  <ShieldCheck className="w-6 h-6" />
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`badge uppercase tracking-wider text-[10px] font-bold ${
                      compat.status === 'CONFLICT'
                        ? 'badge-danger'
                        : compat.status === 'CAUTION_INCOMPLETE_DATA'
                          ? 'badge-warning'
                          : 'badge-success'
                    }`}
                  >
                    {compat.status === 'CONFLICT'
                      ? 'Avoid · Conflict'
                      : compat.status === 'CAUTION_INCOMPLETE_DATA'
                        ? 'Caution · Verify Label'
                        : 'Safe · No Conflicts'}
                  </span>
                  <span className="text-xs font-medium text-[var(--color-surface-600)]">
                    Screened for {compat.memberName}
                  </span>
                </div>
                <h2
                  className={`font-display text-lg font-bold mt-1 ${
                    compat.status === 'CONFLICT'
                      ? 'text-[var(--color-danger-700)]'
                      : compat.status === 'CAUTION_INCOMPLETE_DATA'
                        ? 'text-[var(--color-warning-700)]'
                        : 'text-[var(--color-success-700)]'
                  }`}
                >
                  {compat.status === 'CONFLICT'
                    ? `Potential Conflict Detected (${compat.conflicts.length} rule${compat.conflicts.length > 1 ? 's' : ''} triggered)`
                    : compat.status === 'CAUTION_INCOMPLETE_DATA'
                      ? 'Incomplete Ingredients — Manual Packaging Check Required'
                      : `No Known Conflicts Found in Listed Ingredients for ${compat.memberName}`}
                </h2>
              </div>
            </div>

            {report.alternatives && (
              <button
                type="button"
                onClick={() => onNavigate('alternatives')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--color-surface-900)] hover:bg-[var(--color-surface-800)] text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer shadow-xs"
              >
                <span>View {report.alternatives.recommendations.length} Alternative(s)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {compat.conflicts.length > 0 && (
            <div className="divide-y divide-[var(--color-danger-200)] bg-white/90 rounded-xl border border-[var(--color-danger-200)]">
              {compat.conflicts.map((c, idx) => (
                <div key={idx} className="p-3.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--color-danger-700)]">
                    <span className="badge badge-danger text-[10px]">
                      {c.type.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                    </span>
                    <span>Rule: {c.ruleTriggered}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c.matchedEvidence}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-surface-800)]">{c.explanation}</p>
                </div>
              ))}
            </div>
          )}

          {compat.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-[var(--color-warning-700)] space-y-1">
              {compat.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}

          <p className="text-xs text-[var(--color-surface-600)]">{compat.safetyNotice}</p>
        </div>
      ) : (
        <div className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-surface-600)]">
          <span>
            No family member profile was selected for this analysis. Select a member to run allergy and dietary screening.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('family')}
            className="font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer"
          >
            Select Family Profile
          </button>
        </div>
      )}

      {/* Product Identity & Actions Card */}
      <div className="card p-6">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex items-start gap-5">
            <ProductThumbnail src={product.imageUrl} alt={product.name} size="lg" />
            <div className="space-y-2">
              <div className="text-xs text-[var(--color-surface-500)] flex flex-wrap items-center gap-2">
                <span className="badge badge-primary">{formatSourceLabel(product.source)}</span>
                {product.barcode && (
                  <span className="badge font-mono tabular-nums">Barcode {product.barcode}</span>
                )}
                {product.nutriScore && (
                  <span className="badge badge-accent font-bold">Nutri-Score {product.nutriScore}</span>
                )}
              </div>

              <h1 className="font-display text-2xl font-bold text-[var(--color-surface-900)] [text-wrap:balance]">
                {product.name}
              </h1>

              <p className="text-sm text-[var(--color-surface-600)]">
                {product.brand || 'Brand unavailable'}
                {product.category && ` · ${product.category}`}
                {product.quantity && ` · ${product.quantity}`}
              </p>

              {product.offUrl && (
                <a
                  href={product.offUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary-700)] hover:underline"
                >
                  <span>View record on Open Food Facts</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowPurchaseForm((v) => !v);
                setPurchaseNotice(null);
              }}
              className="btn-primary text-xs py-2 px-4 whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Save as Purchase</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onAddToComparison(product);
                setAddedToCompare(true);
              }}
              className="btn-secondary text-xs py-2 px-4 whitespace-nowrap"
            >
              <Scale className="w-4 h-4 text-[var(--color-surface-600)]" />
              <span>{addedToCompare ? 'Added to Compare' : 'Add to Compare'}</span>
            </button>

            {selectedMember && compat?.memberId !== selectedMember.id && (
              <button
                type="button"
                onClick={() => void onReanalyzeForMember(product)}
                className="btn-secondary text-xs py-2 px-4 whitespace-nowrap"
              >
                <span>Re-check for {selectedMember.name}</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Save Purchase Drawer */}
        {showPurchaseForm && (
          <form
            onSubmit={(e) => void handleSavePurchase(e)}
            className="mt-5 pt-5 border-t border-[var(--color-surface-200)] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label htmlFor="save-purchase-member" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Associated Member
              </label>
              <select
                id="save-purchase-member"
                value={purchaseMemberId}
                onChange={(e) => setPurchaseMemberId(e.target.value)}
                className="input"
              >
                <option value="">Shared Household</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="save-purchase-qty" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Quantity
              </label>
              <input
                id="save-purchase-qty"
                type="number"
                step="any"
                min="0.01"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="input font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="save-purchase-price" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Unit Price ({currency})
              </label>
              <input
                id="save-purchase-price"
                type="number"
                step="any"
                min="0"
                required
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder="e.g. 4.50"
                className="input font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={savingPurchase}
              className="btn-primary py-2.5"
            >
              {savingPurchase ? 'Saving...' : 'Confirm Purchase'}
            </button>
            {purchaseError && (
              <p className="sm:col-span-4 text-xs text-[var(--color-danger-700)]">{purchaseError}</p>
            )}
          </form>
        )}

        {purchaseNotice && (
          <div className="mt-4 p-3 rounded-xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] text-xs text-[var(--color-success-700)]">
            {purchaseNotice}
          </div>
        )}
      </div>

      {/* Missing Data Warnings with Plain-Language Explanations */}
      {report.missingInformationWarnings.length > 0 && (
        <div className="card bg-[var(--color-warning-50)] border-[var(--color-warning-200)] p-5 space-y-3">
          <p className="text-xs font-bold text-[var(--color-warning-800)] flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Missing or Unverified Information Notice</span>
          </p>
          <div className="space-y-2.5">
            {report.missingInformationWarnings.map((w, i) => (
              <div key={i} className="p-3 rounded-xl bg-white/80 border border-[var(--color-warning-200)] space-y-1">
                <p className="text-xs font-medium text-[var(--color-warning-900)]">{w}</p>
                <p className="text-[11px] text-[var(--color-surface-600)] flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 text-[var(--color-warning-600)] shrink-0 mt-0.5" />
                  <span>{explainWarningPlainly(w)}</span>
                </p>
              </div>
            ))}
          </div>
          {report.needsManualCorrection && (
            <div>
              <button
                type="button"
                onClick={() => onNavigate('ocr')}
                className="text-xs font-semibold text-[var(--color-warning-800)] underline cursor-pointer"
              >
                Use OCR Label Scanner to supply missing ingredients
              </button>
            </div>
          )}
        </div>
      )}

      {/* Agent Consolidated Summary */}
      <div className="card p-6 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--color-primary-700)]" />
            <span>Food Intelligence Agent Consolidated Summary</span>
          </h2>
          <span className="badge">
            {report.orchestrationMode === 'gemini_agent'
              ? `Gemini (${report.modelUsed}) · Safety Rules`
              : 'Deterministic Backend'}
          </span>
        </div>
        <p className="text-sm text-[var(--color-surface-700)] leading-relaxed">{report.agentSummary}</p>
        {report.geminiUnavailableReason && (
          <p className="text-xs text-[var(--color-surface-500)] pt-1">
            Note: {report.geminiUnavailableReason}
          </p>
        )}
      </div>

      {/* Nutritional Traffic-Light Bars & Ingredients Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Nutritional Traffic-Light Bars & Macro Chart */}
        <div className="lg:col-span-7 card p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
                Nutritional Analysis (per 100g)
              </h2>
              <p className="text-xs text-[var(--color-surface-500)] mt-0.5">
                Traffic-light indicators evaluated against transparent UK/WHO thresholds.
              </p>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-semibold">
              <span className="inline-flex items-center gap-1 text-[var(--color-success-700)]">
                <span className="w-2 h-2 rounded-full bg-[var(--color-success-500)]" /> Low
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--color-warning-700)]">
                <span className="w-2 h-2 rounded-full bg-[var(--color-warning-500)]" /> Mod
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--color-danger-700)]">
                <span className="w-2 h-2 rounded-full bg-[var(--color-danger-500)]" /> High
              </span>
            </div>
          </div>

          {nut && nut.concerns.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] space-y-1">
              <p className="text-xs font-semibold text-[var(--color-warning-800)]">Nutritional Observations to Watch</p>
              <ul className="list-disc pl-5 text-xs text-[var(--color-warning-800)] space-y-0.5">
                {nut.concerns.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {nut && (
            <div className="space-y-3">
              {nut.observations.map((obs) => {
                const pct = getTrafficLightPercent(obs);
                const isUnavailable = obs.level === 'unavailable' || obs.value === null;
                const barColor =
                  obs.level === 'high'
                    ? 'bg-[var(--color-danger-500)]'
                    : obs.level === 'moderate'
                      ? 'bg-[var(--color-warning-500)]'
                      : obs.level === 'low'
                        ? 'bg-[var(--color-success-500)]'
                        : 'bg-[var(--color-surface-200)]';
                const chipClass =
                  obs.level === 'high'
                    ? 'badge-danger'
                    : obs.level === 'moderate'
                      ? 'badge-warning'
                      : obs.level === 'low'
                        ? 'badge-success'
                        : '';

                return (
                  <div
                    key={obs.nutrient}
                    className="p-3 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--color-surface-900)]">{obs.nutrient}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums font-semibold text-[var(--color-surface-900)]">
                          {obs.value !== null ? `${obs.value} ${obs.unit}` : 'Unavailable'}
                        </span>
                        <span className={`badge text-[10px] py-0 px-2 ${chipClass}`}>
                          {obs.level === 'unavailable'
                            ? 'Unavailable'
                            : obs.level.charAt(0).toUpperCase() + obs.level.slice(1)}
                        </span>
                      </div>
                    </div>

                    {/* Traffic-light meter */}
                    <div className="w-full h-2 rounded-full bg-[var(--color-surface-200)] overflow-hidden">
                      {!isUnavailable && (
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                          style={{ width: `${Math.max(10, pct)}%` }}
                        />
                      )}
                    </div>

                    <p className="text-[11px] text-[var(--color-surface-600)]">{obs.observation}</p>
                  </div>
                );
              })}
            </div>
          )}

          {hasMacroValues && (
            <div className="pt-4 border-t border-[var(--color-surface-200)]">
              <p className="text-xs font-semibold text-[var(--color-surface-600)] mb-3">
                Macronutrient Composition Chart (grams per 100g)
              </p>
              <div className="h-52">
                <Bar
                  data={{
                    labels: macroLabels,
                    datasets: [
                      {
                        label: 'g per 100g',
                        data: macroValues,
                        backgroundColor: ['#0f766e', '#d97706', '#10b981', '#64748b', '#dc2626', '#0d9488'],
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      y: { beginAtZero: true, grid: { color: '#edf3ef' } },
                      x: { grid: { display: false } },
                    },
                  }}
                />
              </div>
            </div>
          )}

          {nut && <p className="text-[11px] text-[var(--color-surface-500)]">{nut.disclaimer}</p>}
        </div>

        {/* Ingredients, Allergens & Additives */}
        <div className="lg:col-span-5 card p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            Ingredients & Allergen Analysis
          </h2>

          <div className="space-y-3 text-sm">
            <div>
              <p className="text-xs font-semibold text-[var(--color-surface-500)] mb-1.5">
                Declared / Detected Allergens
              </p>
              {ing && ing.detectedAllergens.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {ing.detectedAllergens.map((a) => (
                    <span key={a} className="badge badge-danger">
                      {a.charAt(0).toUpperCase() + a.slice(1)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--color-surface-600)]">
                  {ing?.ingredientsAvailable
                    ? 'None matched from standard allergen list (verify packaging for trace/may-contain notices).'
                    : 'Unavailable — ingredients missing.'}
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-[var(--color-surface-100)]">
              <p className="text-xs font-semibold text-[var(--color-surface-500)] mb-1">Additives (E-Numbers)</p>
              <p className="font-mono text-xs text-[var(--color-surface-900)]">
                {ing && ing.detectedAdditives.length > 0 ? ing.detectedAdditives.join(', ') : 'None listed'}
              </p>
            </div>

            <div className="pt-3 border-t border-[var(--color-surface-100)]">
              <p className="text-xs font-semibold text-[var(--color-surface-500)] mb-1.5">Ingredient Text</p>
              {product.ingredientsText ? (
                <p className="text-xs text-[var(--color-surface-700)] leading-relaxed bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] rounded-xl p-3.5">
                  {product.ingredientsText}
                </p>
              ) : (
                <p className="text-xs text-[var(--color-warning-800)] bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] rounded-xl p-3">
                  Ingredients list is unavailable for this item.
                </p>
              )}
            </div>

            {ing && ing.notes.length > 0 && (
              <div className="pt-3 border-t border-[var(--color-surface-100)] space-y-1">
                {ing.notes.map((n, i) => (
                  <p key={i} className="text-xs text-[var(--color-surface-600)]">
                    {n}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Agent Execution Trace */}
      <ExecutionTraceCard report={report} />
    </div>
  );
}

/**
 * Collapsible card showing the ordered backend tool calls (`executionLogs`) run by the
 * Food Intelligence Agent or deterministic fallback, with status badges and timings.
 *
 * @param props - Contains the `AgentAnalysisReport` whose `executionLogs` are displayed.
 * @returns JSX element for the collapsible execution trace panel.
 */
function ExecutionTraceCard({ report }: { report: AgentAnalysisReport }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full p-5 flex items-center justify-between gap-3 text-left hover:bg-[var(--color-surface-50)] transition-colors cursor-pointer"
      >
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)] flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--color-primary-700)] shrink-0" />
            <span>Agent Execution Trace</span>
          </h2>
          <p className="text-xs text-[var(--color-surface-500)] mt-0.5">
            Transparent step-by-step log of backend tools selected (private family profiles never leave the backend).
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="badge font-mono tabular-nums">{report.executionLogs.length} step(s)</span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--color-surface-500)] transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {open && (
        <div className="border-t border-[var(--color-surface-200)] divide-y divide-[var(--color-surface-100)]">
          {report.executionLogs.map((log) => (
            <div
              key={log.step}
              className="p-4 bg-[var(--color-surface-50)]/50 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular-nums text-[var(--color-surface-500)]">
                    Step {log.step}
                  </span>
                  <span className="font-mono font-semibold text-[var(--color-surface-900)]">
                    {log.toolName}
                  </span>
                  <span
                    className={`badge text-[10px] py-0 px-2 ${
                      log.status === 'success'
                        ? 'badge-success'
                        : log.status === 'warning'
                          ? 'badge-warning'
                          : 'badge-danger'
                    }`}
                  >
                    {log.status === 'success' && <CheckCircle2 className="w-3 h-3" />}
                    {log.status === 'warning' && <AlertTriangle className="w-3 h-3" />}
                    {log.status === 'error' && <XCircle className="w-3 h-3" />}
                    <span>{log.status}</span>
                  </span>
                </div>
                <p className="text-[var(--color-surface-600)]">{log.reason}</p>
              </div>
              <span className="badge font-mono tabular-nums shrink-0">{log.durationMs} ms</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
