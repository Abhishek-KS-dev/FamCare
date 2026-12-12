/**
 * Food Analysis Report screen coordinating empty/unavailable states, the compatibility verdict card,
 * product summary and inline purchase form, plain-language warning explanations, traffic-light
 * nutrition meters, ingredients breakdown, and collapsible Agent Execution Trace.
 */
import { AlertTriangle, FileSearch, Info, ScanBarcode, Sparkles, Wallet } from 'lucide-react';
import type {
  AgentAnalysisReport,
  FamilyMemberRecord,
  ProductData,
} from '../services/api.ts';
import type { NavSection } from './OverviewSection.tsx';
import { CompatibilityVerdictCard } from './food-analysis/CompatibilityVerdictCard.tsx';
import { ExecutionTraceCard } from './food-analysis/ExecutionTraceCard.tsx';
import { IngredientsBreakdownCard } from './food-analysis/IngredientsBreakdownCard.tsx';
import { NutrientTrafficLightsCard } from './food-analysis/NutrientTrafficLightsCard.tsx';
import { PendingActionsCard } from './food-analysis/PendingActionsCard.tsx';
import { ProductSummaryCard } from './food-analysis/ProductSummaryCard.tsx';
import { explainWarningPlainly } from './food-analysis/helpers.ts';

interface FoodAnalysisSectionProps {
  report: AgentAnalysisReport | null;
  activeFamilyId: string;
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  selectedMemberIds?: string[];
  currency: string;
  onNavigate: (section: NavSection) => void;
  onAddToComparison: (product: ProductData) => void;
  onPurchaseSaved: () => Promise<void>;
  onReanalyzeForMember: (product: ProductData) => Promise<void>;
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
  selectedMemberIds,
  currency,
  onNavigate,
  onAddToComparison,
  onPurchaseSaved,
  onReanalyzeForMember,
}: FoodAnalysisSectionProps) {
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
  const hasCompatibilityIssue =
    (report.groupSummary?.conflictCount ?? 0) > 0 ||
    report.familyCompatibility?.status === 'CONFLICT';

  return (
    <div className="space-y-6">
      <CompatibilityVerdictCard
        compat={report.familyCompatibility}
        memberCompatibility={report.memberCompatibility}
        groupSummary={report.groupSummary}
        alternativesCount={report.alternatives ? report.alternatives.recommendations.length : null}
        onNavigate={onNavigate}
      />

      <ProductSummaryCard
        product={product}
        compat={report.familyCompatibility}
        activeFamilyId={activeFamilyId}
        members={members}
        selectedMember={selectedMember}
        selectedMemberIds={selectedMemberIds}
        currency={currency}
        onAddToComparison={onAddToComparison}
        onPurchaseSaved={onPurchaseSaved}
        onReanalyzeForMember={onReanalyzeForMember}
      />

      {report.budgetWatch &&
        (report.budgetWatch.warningLevel === 'exceeded' ||
          report.budgetWatch.warningLevel === 'projected_over') &&
        report.budgetWatch.message && (
          <div className="card bg-[var(--color-accent-50)] border-[var(--color-accent-200)] p-4 flex items-start gap-3 text-xs text-[var(--color-accent-900)]">
            <Wallet className="w-4 h-4 text-[var(--color-accent-700)] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Budget Watch Alert</p>
              <p className="mt-0.5">{report.budgetWatch.message}</p>
            </div>
          </div>
        )}

      {report.clarificationRequest && (
        <div className="card bg-[var(--color-warning-50)] border-[var(--color-warning-200)] p-4 space-y-2 text-xs">
          <p className="font-bold text-[var(--color-warning-900)]">Clarification Needed</p>
          <p className="text-[var(--color-surface-800)]">{report.clarificationRequest.question}</p>
          {report.clarificationRequest.options.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {report.clarificationRequest.options.map((opt) => (
                <span key={opt} className="badge">
                  {opt}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {report.pendingActions && report.pendingActions.length > 0 && (
        <PendingActionsCard actions={report.pendingActions} onPurchaseSaved={onPurchaseSaved} />
      )}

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <NutrientTrafficLightsCard
          product={product}
          nutritionalAnalysis={report.nutritionalAnalysis}
          fullWidth={!hasCompatibilityIssue}
        />
        {hasCompatibilityIssue && (
          <IngredientsBreakdownCard
            product={product}
            ingredientAnalysis={report.ingredientAnalysis}
            familyCompatibility={report.familyCompatibility}
          />
        )}
      </div>

      <ExecutionTraceCard report={report} />
    </div>
  );
}
