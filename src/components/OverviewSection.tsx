/**
 * Household overview dashboard screen coordinating the responsive 12-column bento desktop
 * layout and compact mobile layout:
 * - Row 1: Hero greeting + factual insight line (8 cols) & multi-member Screening card (4 cols)
 * - Row 2: 4 KPI stat tiles (2x2 on mobile/md, 4-in-row on lg+)
 * - Row 3: 6-month chart (>= 2 months, lazy-loaded, 7 cols) & Latest Report (5 cols)
 * - Row 4: Recent Activity (list on mobile / table on desktop, 8 cols) & Quick Actions (4 cols)
 * - Mobile FAB speed-dial for Barcode / OCR / Manual above the bottom nav.
 */
import { FileSearch, Plus, ScanBarcode, Utensils, X } from 'lucide-react';
import { useState } from 'react';
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
  PurchaseRecord,
} from '../services/api.ts';
import { CaptureMethodsCard } from './overview/CaptureMethodsCard.tsx';
import { buildOverviewInsightLine, type NavSection } from './overview/helpers.ts';
import { OverviewAnalyticsGrid } from './overview/OverviewAnalyticsGrid.tsx';
import { OverviewHeroCard } from './overview/OverviewHeroCard.tsx';
import { OverviewStatsGrid } from './overview/OverviewStatsGrid.tsx';
import { RecentPurchasesCard } from './overview/RecentPurchasesCard.tsx';
import { ScreeningSummaryCard } from './overview/ScreeningSummaryCard.tsx';

export type { NavSection };

interface OverviewSectionProps {
  familyName: string;
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  selectedMembers?: FamilyMemberRecord[];
  purchases: PurchaseRecord[];
  budgetSummary: BudgetSummaryResponse | null;
  latestReport: AgentAnalysisReport | null;
  currency: string;
  loading?: boolean;
  onRefresh?: () => void;
  onNavigate: (section: NavSection) => void;
}

function OverviewSkeleton() {
  return (
    <div className="space-y-4 lg:space-y-6 max-w-[1360px] mx-auto" aria-busy="true" aria-label="Loading overview">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
        <div className="lg:col-span-8 h-40 skeleton rounded-2xl" />
        <div className="lg:col-span-4 h-40 skeleton rounded-2xl" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="h-28 card skeleton" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
        <div className="lg:col-span-7 h-56 card skeleton" />
        <div className="lg:col-span-5 h-56 card skeleton" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
        <div className="lg:col-span-8 h-52 card skeleton" />
        <div className="lg:col-span-4 h-52 card skeleton hidden md:block" />
      </div>
    </div>
  );
}

/**
 * Main Overview dashboard section.
 */
export function OverviewSection({
  familyName,
  members,
  selectedMember,
  selectedMembers,
  purchases,
  budgetSummary,
  latestReport,
  currency,
  loading = false,
  onRefresh,
  onNavigate,
}: OverviewSectionProps) {
  const [fabOpen, setFabOpen] = useState(false);

  const safeMembers = Array.isArray(members) ? members : [];
  const safePurchases = Array.isArray(purchases) ? purchases : [];
  const effectiveSelectedMembers =
    Array.isArray(selectedMembers) && selectedMembers.length > 0
      ? selectedMembers
      : selectedMembers !== undefined
        ? []
        : selectedMember
          ? [selectedMember]
          : [];

  if (loading && safeMembers.length === 0 && safePurchases.length === 0 && !budgetSummary) {
    return <OverviewSkeleton />;
  }

  const insightLine = buildOverviewInsightLine({
    budgetSummary,
    purchases: safePurchases,
    latestReport,
  });

  return (
    <div className="space-y-3 sm:space-y-4 lg:space-y-6 pb-24 md:pb-0 max-w-[1360px] mx-auto section-transition">
      {/* Row 1: Bento 12-col (Hero 8 cols + Screening 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 lg:gap-6 items-stretch">
        <div className="lg:col-span-8">
          <OverviewHeroCard
            familyName={familyName}
            membersCount={safeMembers.length}
            selectedMembers={effectiveSelectedMembers}
            insightLine={insightLine}
            onNavigate={onNavigate}
            onRefresh={onRefresh}
            refreshing={loading}
          />
        </div>
        <div className="lg:col-span-4">
          <ScreeningSummaryCard
            members={safeMembers}
            selectedMembers={effectiveSelectedMembers}
            onNavigate={onNavigate}
          />
        </div>
      </div>

      {/* Row 2: 4 KPI Stat Tiles (2x2 mobile/md, 4-in-row lg+) */}
      <OverviewStatsGrid
        members={safeMembers}
        purchasesCount={safePurchases.length}
        budgetSummary={budgetSummary}
        latestReport={latestReport}
        currency={currency}
        onNavigate={onNavigate}
      />

      {/* Mobile-only compact 3-button Capture Row */}
      <div className="md:hidden">
        <CaptureMethodsCard onNavigate={onNavigate} />
      </div>

      {/* Row 3: 6-Month Chart (7 cols) & Latest Food Intelligence Report (5 cols) */}
      <OverviewAnalyticsGrid
        budgetSummary={budgetSummary}
        latestReport={latestReport}
        onNavigate={onNavigate}
      />

      {/* Row 4: Recent Activity (8 cols) & Quick Actions (4 cols, desktop/tablet) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 lg:gap-6 items-stretch">
        <div className="lg:col-span-8">
          <RecentPurchasesCard
            purchases={safePurchases}
            currency={currency}
            onNavigate={onNavigate}
          />
        </div>
        <div className="hidden md:block lg:col-span-4">
          <CaptureMethodsCard onNavigate={onNavigate} />
        </div>
      </div>

      {/* Mobile Floating Action Button (Scan) with Speed-Dial above bottom nav */}
      <div className="md:hidden fixed bottom-20 right-4 z-30 flex flex-col items-end gap-2">
        {fabOpen && (
          <div
            role="menu"
            aria-label="Quick scan speed dial"
            className="flex flex-col items-end gap-2 dropdown-enter"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabOpen(false);
                onNavigate('manual');
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-white border border-[var(--color-surface-200)] shadow-dropdown text-xs font-semibold text-[var(--color-surface-900)] flex items-center gap-2 active:scale-95 transition-transform cursor-pointer"
            >
              <span>Manual Entry</span>
              <Utensils className="w-4 h-4 text-[var(--color-success-700)]" />
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabOpen(false);
                onNavigate('ocr');
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-white border border-[var(--color-surface-200)] shadow-dropdown text-xs font-semibold text-[var(--color-surface-900)] flex items-center gap-2 active:scale-95 transition-transform cursor-pointer"
            >
              <span>OCR Label</span>
              <FileSearch className="w-4 h-4 text-[var(--color-accent-700)]" />
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabOpen(false);
                onNavigate('scan');
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-white border border-[var(--color-surface-200)] shadow-dropdown text-xs font-semibold text-[var(--color-surface-900)] flex items-center gap-2 active:scale-95 transition-transform cursor-pointer"
            >
              <span>Scan Barcode</span>
              <ScanBarcode className="w-4 h-4 text-[var(--color-primary-700)]" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((prev) => !prev)}
          aria-label={fabOpen ? 'Close quick scan actions' : 'Quick scan actions'}
          aria-expanded={fabOpen}
          className="w-14 h-14 rounded-full bg-[var(--color-primary-700)] hover:bg-[var(--color-primary-800)] text-white shadow-lg flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
        >
          {fabOpen ? <X className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
        </button>
      </div>
    </div>
  );
}
