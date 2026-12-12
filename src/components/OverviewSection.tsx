/**
 * Household overview dashboard screen coordinating the hero greeting, KPI cards,
 * quick capture launchers, 6-month expenditure graph, and recent purchases table.
 * Receives household state from `src/App.tsx`.
 */
import type {
  AgentAnalysisReport,
  BudgetSummaryResponse,
  FamilyMemberRecord,
  PurchaseRecord,
} from '../services/api.ts';
import { CaptureMethodsCard } from './overview/CaptureMethodsCard.tsx';
import type { NavSection } from './overview/helpers.ts';
import { OverviewAnalyticsGrid } from './overview/OverviewAnalyticsGrid.tsx';
import { OverviewHeroCard } from './overview/OverviewHeroCard.tsx';
import { OverviewStatsGrid } from './overview/OverviewStatsGrid.tsx';
import { RecentPurchasesCard } from './overview/RecentPurchasesCard.tsx';

export type { NavSection };

interface OverviewSectionProps {
  familyName: string;
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  purchases: PurchaseRecord[];
  budgetSummary: BudgetSummaryResponse | null;
  latestReport: AgentAnalysisReport | null;
  currency: string;
  onNavigate: (section: NavSection) => void;
}

/**
 * Main Overview dashboard section showing household metrics, budget utilization ring/bar,
 * 6-month spending vs. budget chart, active family member summary, and recent activity.
 * Purely reads props passed down from `App.tsx` (`members`, `purchases`, `budgetSummary`, `latestReport`).
 *
 * @param props - Household metrics, selected member, latest report, currency, and `onNavigate` handler.
 * @returns JSX element for the Overview dashboard.
 */
export function OverviewSection({
  familyName,
  members,
  selectedMember,
  purchases,
  budgetSummary,
  latestReport,
  currency,
  onNavigate,
}: OverviewSectionProps) {
  return (
    <div className="space-y-7">
      <OverviewHeroCard
        familyName={familyName}
        selectedMember={selectedMember}
        onNavigate={onNavigate}
      />

      <OverviewStatsGrid
        members={members}
        selectedMember={selectedMember}
        purchasesCount={purchases.length}
        budgetSummary={budgetSummary}
        latestReport={latestReport}
        currency={currency}
        onNavigate={onNavigate}
      />

      <CaptureMethodsCard onNavigate={onNavigate} />

      <OverviewAnalyticsGrid
        budgetSummary={budgetSummary}
        selectedMember={selectedMember}
        latestReport={latestReport}
        onNavigate={onNavigate}
      />

      <RecentPurchasesCard
        purchases={purchases}
        currency={currency}
        onNavigate={onNavigate}
      />
    </div>
  );
}
