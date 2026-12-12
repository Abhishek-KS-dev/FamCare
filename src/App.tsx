/**
 * Root application shell for NutriGuard. Manages authentication state, active family and
 * screening-member selection, workspace data loading (`families`, `members`, `purchases`,
 * `budgetSummary`), navigation across all 11 screens (desktop sidebar, sticky header, mobile
 * drawer, and bottom tab bar), and shared food-analysis/comparison state.
 */
import {
  ChevronRight,
  ClipboardCheck,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  ScanBarcode,
  Settings,
  ShoppingBag,
  Sparkles,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useState, type ComponentType } from 'react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { HeaderMemberSelector } from './components/HeaderMemberSelector.tsx';
import type { NavSection } from './components/OverviewSection.tsx';
import {
  clearMemberSelection,
  loadPersistedMemberIds,
  savePersistedMemberIds,
  selectAllMembers,
  toggleMemberSelection,
} from './utils/memberSelection.ts';
import {
  api,
  setAuthToken,
  type AgentAnalysisReport,
  type AlternativeSearchResult,
  type AuthUser,
  type BudgetSummaryResponse,
  type FamilyMemberRecord,
  type FamilyRecord,
  type HealthResponse,
  type ProductData,
  type PurchaseRecord,
} from './services/api.ts';
import { currentMonthKey } from './utils/format.ts';

// Lazy-load heavy dashboard sections so scanners, OCR, and charts split into async chunks.
const OverviewSection = lazy(() =>
  import('./components/OverviewSection.tsx').then((m) => ({ default: m.OverviewSection }))
);
const BarcodeScannerSection = lazy(() =>
  import('./components/BarcodeScannerSection.tsx').then((m) => ({ default: m.BarcodeScannerSection }))
);
const OcrScannerSection = lazy(() =>
  import('./components/OcrScannerSection.tsx').then((m) => ({ default: m.OcrScannerSection }))
);
const ManualEntrySection = lazy(() =>
  import('./components/ManualEntrySection.tsx').then((m) => ({ default: m.ManualEntrySection }))
);
const FoodAnalysisSection = lazy(() =>
  import('./components/FoodAnalysisSection.tsx').then((m) => ({ default: m.FoodAnalysisSection }))
);
const AlternativesSection = lazy(() =>
  import('./components/AlternativesSection.tsx').then((m) => ({ default: m.AlternativesSection }))
);
const ComparisonSection = lazy(() =>
  import('./components/ComparisonSection.tsx').then((m) => ({ default: m.ComparisonSection }))
);
const PurchaseHistorySection = lazy(() =>
  import('./components/PurchaseHistorySection.tsx').then((m) => ({ default: m.PurchaseHistorySection }))
);
const BudgetManagementSection = lazy(() =>
  import('./components/BudgetManagementSection.tsx').then((m) => ({ default: m.BudgetManagementSection }))
);
const FamilyProfilesSection = lazy(() =>
  import('./components/FamilyProfilesSection.tsx').then((m) => ({ default: m.FamilyProfilesSection }))
);
const SettingsSection = lazy(() =>
  import('./components/SettingsSection.tsx').then((m) => ({ default: m.SettingsSection }))
);

/**
 * Skeleton placeholder displayed by `Suspense` while a lazy-loaded section chunk downloads.
 *
 * @returns JSX skeleton layout matching dashboard cards.
 */
function SectionSkeletonFallback() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading section">
      <div className="h-8 w-56 skeleton" />
      <div className="h-4 w-80 skeleton" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
        <div className="h-32 card skeleton" />
        <div className="h-32 card skeleton" />
        <div className="h-32 card skeleton" />
      </div>
      <div className="h-56 card skeleton" />
    </div>
  );
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
  group: 'main' | 'identify' | 'intelligence' | 'household';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'main' },
  { id: 'scan', label: 'Scan Product', icon: ScanBarcode, group: 'identify' },
  { id: 'ocr', label: 'OCR Label Scanner', icon: FileSearch, group: 'identify' },
  { id: 'manual', label: 'Manual Food Entry', icon: Utensils, group: 'identify' },
  { id: 'analysis', label: 'Food Analysis', icon: ClipboardCheck, group: 'intelligence' },
  { id: 'alternatives', label: 'Alternatives', icon: Sparkles, group: 'intelligence' },
  { id: 'compare', label: 'Product Comparison', icon: Scale, group: 'intelligence' },
  { id: 'family', label: 'Family Profiles', icon: Users, group: 'household' },
  { id: 'purchases', label: 'Purchase History', icon: ShoppingBag, group: 'household' },
  { id: 'budget', label: 'Budget Management', icon: Wallet, group: 'household' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'household' },
];

const MOBILE_PRIMARY_TABS: Array<{ id: NavSection; label: string; icon: ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Home', icon: LayoutDashboard },
  { id: 'scan', label: 'Scan', icon: ScanBarcode },
  { id: 'manual', label: 'Manual', icon: Utensils },
  { id: 'analysis', label: 'Analysis', icon: ClipboardCheck },
];

/**
 * Extracts 1–2 uppercase avatar initials from a display name for the Screening selector.
 *
 * @param name - Full or single-word member name.
 * @returns Up to two uppercase initials, or `'?'` if empty.
 */
function getInitials(name: string): string {
  // Split on any whitespace sequence (`\s+`) so extra spaces don't create blank tokens.
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Top-level NutriGuard React shell. Coordinates user login state, household data loading
 * (`api.health`, `api.listFamilies`, `api.listMembers`, `api.listPurchases`,
 * `api.getBudgetSummary`), re-analysis actions (`api.analyzeWithAgent`), navigation between
 * dashboard sections, and responsive desktop/mobile layouts.
 *
 * @returns Auth screen when signed out, or the full workspace shell once authenticated.
 */
export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Shell-only UI states
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Household data
  const [families, setFamilies] = useState<FamilyRecord[]>([]);
  const [activeFamilyId, setActiveFamilyId] = useState<string>('');
  const [members, setMembers] = useState<FamilyMemberRecord[]>([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [budgetMonth, setBudgetMonth] = useState<string>(currentMonthKey());
  const [budgetSummary, setBudgetSummary] = useState<BudgetSummaryResponse | null>(null);

  // Analysis & comparison state
  const [latestReport, setLatestReport] = useState<AgentAnalysisReport | null>(null);
  const [comparisonProducts, setComparisonProducts] = useState<ProductData[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Probe `/api/health` once on mount so Settings can display Gemini/MongoDB availability.
  useEffect(() => {
    api
      .health()
      .then(setHealth)
      .catch(() => {
        // Non-blocking health check
      });
  }, []);

  /**
   * Fetches members, purchases, and the monthly budget summary in parallel for one family
   * group, preserving the currently selected member if they still belong to that family.
   *
   * @param familyId - Active family group ID.
   * @param month - Budget month key in `YYYY-MM` format.
   * @returns Promise that resolves once household state updates.
   */
  const loadFamilyScopedData = useCallback(
    async (familyId: string, month: string) => {
      if (!familyId) return;
      try {
        const [membersRes, purchasesRes, budgetRes] = await Promise.all([
          api.listMembers(familyId),
          api.listPurchases(familyId),
          api.getBudgetSummary(familyId, month),
        ]);
        const nextMembers = Array.isArray(membersRes?.members) ? membersRes.members : [];
        const nextPurchases = Array.isArray(purchasesRes?.purchases) ? purchasesRes.purchases : [];
        setMembers(nextMembers);
        setPurchases(nextPurchases);
        setBudgetSummary(budgetRes ?? null);
        setSelectedMemberIds(loadPersistedMemberIds(familyId, nextMembers));
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : 'Unable to load household data.');
      }
    },
    []
  );

  /**
   * Loads all family groups for the signed-in user, picks an active family (keeping the
   * current one if still present), and triggers `loadFamilyScopedData` for that family.
   *
   * @returns Promise that resolves after workspace state settles.
   */
  const loadAllWorkspace = useCallback(async () => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const familiesRes = await api.listFamilies();
      const fams = Array.isArray(familiesRes?.families) ? familiesRes.families : [];
      setFamilies(fams);
      const nextFamilyId =
        activeFamilyId && fams.some((f) => f.id === activeFamilyId)
          ? activeFamilyId
          : fams[0]?.id || '';
      setActiveFamilyId(nextFamilyId);
      if (nextFamilyId) {
        await loadFamilyScopedData(nextFamilyId, budgetMonth);
      }
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to load workspace.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, [activeFamilyId, budgetMonth, loadFamilyScopedData]);

  // Trigger initial workspace load as soon as a user signs in or switches accounts.
  useEffect(() => {
    if (user) {
      void loadAllWorkspace();
    }
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload members, purchases, and budget stats whenever the active family or month changes.
  useEffect(() => {
    if (user && activeFamilyId) {
      void loadFamilyScopedData(activeFamilyId, budgetMonth);
    }
  }, [user, activeFamilyId, budgetMonth, loadFamilyScopedData]);

  /**
   * Clears the auth token and resets all household, analysis, and comparison state on sign-out.
   *
   * @returns Nothing.
   */
  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setFamilies([]);
    setActiveFamilyId('');
    setMembers([]);
    setSelectedMemberIds([]);
    setPurchases([]);
    setBudgetSummary(null);
    setLatestReport(null);
    setComparisonProducts([]);
    setSection('overview');
  };

  /**
   * Stores a newly generated food intelligence report and switches to the Food Analysis view.
   *
   * @param report - Completed agent analysis report returned by any entry/scanner screen.
   * @returns Nothing.
   */
  const handleAnalysisComplete = (report: AgentAnalysisReport) => {
    setLatestReport(report);
    setSection('analysis');
  };

  /**
   * Appends a product to the comparison queue (capped at 4 items) while ignoring duplicates
   * matched by barcode or internal product ID.
   *
   * @param product - Product object to queue for side-by-side comparison.
   * @returns Nothing.
   */
  const handleAddToComparison = (product: ProductData) => {
    setComparisonProducts((prev) => {
      if (prev.length >= 4) return prev;
      if (
        prev.some(
          (p) => (p.barcode && product.barcode && p.barcode === product.barcode) || p.id === product.id
        )
      ) {
        return prev;
      }
      return [...prev, product];
    });
  };

  /**
   * Runs a fresh agent analysis for an alternative product's barcode against the currently
   * selected family member and opens the Food Analysis screen with the result.
   *
   * @param barcode - Product barcode chosen from the Alternatives view.
   * @returns Promise that resolves once analysis finishes or sets `workspaceError`.
   */
  const handleInspectBarcode = async (barcode: string) => {
    try {
      const { report } = await api.analyzeWithAgent({
        taskType: 'barcode_analysis',
        barcode,
        familyId: activeFamilyId || null,
        familyMemberId: selectedMember?.id ?? null,
        memberIds: selectedMemberIds,
        requestAlternatives: false,
      });
      setLatestReport(report);
      setSection('analysis');
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to analyze selected product.');
    }
  };

  /**
   * Re-evaluates the current product against whichever family member is currently selected,
   * preserving `verifiedByUser` for OCR or manual products and picking the matching agent task.
   *
   * @param product - Product currently shown in the Food Analysis report.
   * @returns Promise that resolves once the updated report is stored.
   */
  const handleReanalyzeForMember = async (product: ProductData) => {
    try {
      // Choose the original analysis pipeline based on where the product data came from.
      const taskType =
        product.source === 'open_food_facts' && product.barcode
          ? 'barcode_analysis'
          : product.source === 'ocr_verified'
            ? 'ocr_analysis'
            : 'manual_analysis';
      const { report } = await api.analyzeWithAgent({
        taskType,
        barcode: product.barcode || undefined,
        product: taskType !== 'barcode_analysis' ? { ...product, verifiedByUser: true } : undefined,
        familyId: activeFamilyId || null,
        familyMemberId: selectedMember?.id ?? null,
        memberIds: selectedMemberIds,
        requestAlternatives: false,
      });
      setLatestReport(report);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to re-analyze product.');
    }
  };

  /**
   * Patches only the `alternatives` slice onto `latestReport` when the Alternatives screen
   * completes a search or category refinement.
   *
   * @param alternatives - Updated alternative candidates and exclusion counts.
   * @returns Nothing.
   */
  const handleUpdateAlternatives = (alternatives: AlternativeSearchResult) => {
    setLatestReport((prev) => (prev ? { ...prev, alternatives } : prev));
  };

  const handleChangeSelectedMemberIds = useCallback(
    (nextIds: string[]) => {
      const safeNext = Array.isArray(nextIds) ? nextIds : [];
      setSelectedMemberIds(safeNext);
      if (activeFamilyId) {
        savePersistedMemberIds(activeFamilyId, safeNext);
      }
    },
    [activeFamilyId]
  );

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const safeFamilies = Array.isArray(families) ? families : [];
  const safeMembers = Array.isArray(members) ? members : [];
  const safeSelectedIds = Array.isArray(selectedMemberIds) ? selectedMemberIds : [];
  const activeFamily = safeFamilies.find((f) => f.id === activeFamilyId) ?? safeFamilies[0] ?? null;
  const selectedMembers = safeMembers.filter((m) => safeSelectedIds.includes(m.id));
  const selectedMember = selectedMembers[0] ?? null;
  const currentNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0];
  const currency = user.currency || 'USD';
  const isMoreSectionActive = !MOBILE_PRIMARY_TABS.some((t) => t.id === section);

  /**
   * Switches the visible workspace section and closes transient mobile/dropdown menus.
   *
   * @param next - Target navigation section ID.
   * @returns Nothing.
   */
  const navigateTo = (next: NavSection) => {
    setSection(next);
    setMobileMenuOpen(false);
    setWorkspaceError(null);
  };

  /**
   * Renders one grouped set of sidebar navigation buttons (`main`, `identify`, `intelligence`,
   * or `household`), adapting labels and badges for compact vs. expanded sidebar width.
   *
   * @param title - Uppercase section heading shown above expanded nav items.
   * @param group - Navigation group key used to filter `NAV_ITEMS`.
   * @param collapsed - Whether the desktop sidebar is collapsed into icon-only mode.
   * @returns JSX element for the sidebar group.
   */
  const GROUP_LABEL_COLORS: Record<NavItem['group'], string> = {
    main: 'text-[var(--color-primary-700)]',
    identify: 'text-[var(--color-primary-700)]',
    intelligence: 'text-[var(--color-accent-700)]',
    household: 'text-[var(--color-violet-700)]',
  };

  const renderNavGroup = (title: string, group: NavItem['group'], collapsed = false) => {
    const items = NAV_ITEMS.filter((i) => i.group === group);
    return (
      <div className="space-y-1">
        {title && !collapsed && (
          <p className={`px-3 pt-4 pb-1 text-[11px] font-bold uppercase tracking-wider ${GROUP_LABEL_COLORS[group]}`}>
            {title}
          </p>
        )}
        {title && collapsed && <div className="my-2 mx-2 border-t border-[var(--color-surface-200)]" />}
        {items.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`group relative w-full flex items-center ${
                collapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'
              } text-sm font-medium rounded-xl transition-all duration-150 whitespace-nowrap cursor-pointer border ${
                active
                  ? 'bg-[var(--color-primary-100)]/75 border-[var(--color-primary-200)]/80 text-[var(--color-primary-900)] font-semibold shadow-xs'
                  : 'border-transparent text-[var(--color-surface-600)] hover:bg-white/70 hover:text-[var(--color-surface-900)]'
              }`}
            >
              {/* Accent bar on active item */}
              <span
                aria-hidden="true"
                className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full transition-all duration-200 ${
                  active
                    ? 'h-5 bg-[var(--color-primary-600)] opacity-100'
                    : 'h-0 bg-transparent opacity-0'
                }`}
              />
              <Icon
                className={`w-4 h-4 shrink-0 transition-colors ${
                  active
                    ? 'text-[var(--color-primary-700)]'
                    : 'text-[var(--color-surface-500)] group-hover:text-[var(--color-primary-700)]'
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {!collapsed && item.id === 'compare' && comparisonProducts.length > 0 && (
                <span className="ml-auto px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)]">
                  {comparisonProducts.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen relative overflow-x-clip bg-gradient-to-br from-[var(--color-canvas-mint)] via-[var(--color-canvas-sage)] to-white text-[var(--color-surface-900)] flex">
      {/* Subtle low-opacity ambient colour blobs (non-interactive) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-28 right-0 w-[420px] h-[420px] rounded-full bg-[var(--color-primary-200)]/25 blur-3xl z-0"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 left-1/4 w-[360px] h-[360px] rounded-full bg-[var(--color-accent-100)]/30 blur-3xl z-0"
      />

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 bg-[var(--color-sidebar-tint)]/95 backdrop-blur-md border-r border-[var(--color-surface-200)]/90 min-h-screen sticky top-0 h-screen transition-[width] duration-200 ease-out z-20 ${
          sidebarCollapsed ? 'w-[74px]' : 'w-64'
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={`h-16 border-b border-[var(--color-surface-200)] flex items-center shrink-0 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed ? (
            <div className="flex items-center gap-2.5 min-w-0">
                <img src="/logofam.png" alt="FamCare" className="w-10 h-10" />
              <div className="min-w-0">
                <span className="font-display text-lg font-bold tracking-tight text-[var(--color-surface-900)] whitespace-nowrap">
                  FamCare
                </span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-[var(--color-surface-100)] transition-colors cursor-pointer"
            >
              <img src="/logofam.png" alt="FamCare" className="w-8 h-8 object-contain" />
            </button>
          )}

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="p-1.5 text-[var(--color-surface-400)] hover:text-[var(--color-surface-800)] hover:bg-[var(--color-surface-100)] rounded-lg cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Expand button row when collapsed */}
        {sidebarCollapsed && (
          <div className="px-2 pt-3 flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="p-2 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] hover:bg-[var(--color-surface-100)] rounded-xl cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Navigation Groups */}
        <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {renderNavGroup('', 'main', sidebarCollapsed)}
          {renderNavGroup('Identification', 'identify', sidebarCollapsed)}
          {renderNavGroup('Intelligence', 'intelligence', sidebarCollapsed)}
          {renderNavGroup('Household & Budget', 'household', sidebarCollapsed)}
        </nav>

        {/* User Footer */}
        <div className="p-3 border-t border-[var(--color-surface-200)]/80 shrink-0">
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div
                title={`${user.name} (${user.email})`}
                className="w-9 h-9 rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)] font-bold text-xs flex items-center justify-center border border-[var(--color-primary-200)] shadow-xs"
              >
                {getInitials(user.name)}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="p-2 text-[var(--color-surface-500)] hover:text-[var(--color-danger-700)] hover:bg-[var(--color-danger-50)] rounded-lg cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-white/85 border border-[var(--color-surface-200)] p-2.5 shadow-xs space-y-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)] font-bold text-xs flex items-center justify-center border border-[var(--color-primary-200)] shrink-0">
                  {getInitials(user.name)}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--color-surface-900)] truncate">{user.name}</p>
                  <p className="text-[11px] text-[var(--color-surface-500)] truncate">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-[var(--color-surface-700)] hover:text-[var(--color-danger-700)] bg-[var(--color-surface-50)] hover:bg-[var(--color-danger-50)] border border-[var(--color-surface-200)] hover:border-[var(--color-danger-200)] rounded-xl transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[var(--color-surface-900)]/35 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-[var(--color-surface-200)] shadow-dropdown drawer-enter">
            <div className="h-16 px-4 border-b border-[var(--color-surface-200)] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img src="/logofam.png" alt="FamCare" className="w-8 h-8 object-contain" />
                <span className="font-display text-base font-bold text-[var(--color-surface-900)]">FamCare</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] rounded-lg hover:bg-[var(--color-surface-100)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile drawer navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {renderNavGroup('', 'main')}
              {renderNavGroup('Identification', 'identify')}
              {renderNavGroup('Intelligence', 'intelligence')}
              {renderNavGroup('Household & Budget', 'household')}
            </nav>
            <div className="p-4 border-t border-[var(--color-surface-200)] bg-[var(--color-surface-50)] space-y-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)] font-bold text-xs flex items-center justify-center shrink-0">
                  {getInitials(user.name)}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--color-surface-900)] truncate">{user.name}</p>
                  <p className="text-[11px] text-[var(--color-surface-500)] truncate">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[var(--color-surface-700)] bg-white border border-[var(--color-surface-200)] rounded-xl cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Viewport */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Sticky Translucent Blur Header */}
        <header className="h-16 bg-white/75 backdrop-blur-md border-b border-[var(--color-surface-200)]/80 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 text-[var(--color-surface-600)] hover:text-[var(--color-surface-900)] hover:bg-[var(--color-surface-100)] rounded-xl cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 sm:gap-2 text-sm min-w-0">
              <span className="text-xs font-medium text-[var(--color-surface-500)] hidden sm:inline whitespace-nowrap">
                {activeFamily?.name || 'Household'}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--color-surface-300)] hidden sm:inline shrink-0" aria-hidden="true" />
              <span className="font-display font-bold text-[var(--color-surface-900)] truncate text-sm sm:text-base">
                {currentNav.label}
              </span>
            </div>
          </div>

          {/* Multi-member Screening Selector Dropdown */}
          <HeaderMemberSelector
            members={members}
            selectedMemberIds={selectedMemberIds}
            onChangeSelectedIds={handleChangeSelectedMemberIds}
          />
        </header>

        {/* Main Content Area with Smooth Section Transition */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto">
          {workspaceError && (
            <div className="mb-6 p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)] flex items-center justify-between shadow-xs">
              <span className="font-medium">{workspaceError}</span>
              <button
                type="button"
                onClick={() => setWorkspaceError(null)}
                className="text-[var(--color-danger-700)] font-semibold hover:underline ml-4 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {loadingWorkspace && families.length === 0 ? (
            <div className="space-y-4">
              <div className="h-8 w-64 skeleton" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-28 card skeleton" />
                ))}
              </div>
            </div>
          ) : (
            <ErrorBoundary key={section} scope="section" sectionName={currentNav.label}>
              <Suspense fallback={<SectionSkeletonFallback />}>
                <div key={section} className="section-transition">
              {section === 'overview' && (
                <OverviewSection
                  familyName={activeFamily?.name || 'Household'}
                  members={safeMembers}
                  selectedMember={selectedMember}
                  selectedMembers={selectedMembers}
                  purchases={purchases}
                  budgetSummary={budgetSummary}
                  latestReport={latestReport}
                  currency={currency}
                  loading={loadingWorkspace}
                  onRefresh={() => void loadAllWorkspace()}
                  onNavigate={navigateTo}
                />
              )}

              {section === 'scan' && (
                <BarcodeScannerSection
                  selectedMember={selectedMember}
                  selectedMemberIds={selectedMemberIds}
                  onAnalysisComplete={handleAnalysisComplete}
                  onNavigate={navigateTo}
                />
              )}

              {section === 'ocr' && (
                <OcrScannerSection
                  selectedMember={selectedMember}
                  selectedMemberIds={selectedMemberIds}
                  onAnalysisComplete={handleAnalysisComplete}
                />
              )}

              {section === 'manual' && (
                <ManualEntrySection
                  selectedMember={selectedMember}
                  selectedMemberIds={selectedMemberIds}
                  activeFamilyId={activeFamilyId}
                  onAnalysisComplete={handleAnalysisComplete}
                  onPurchaseSaved={() => loadFamilyScopedData(activeFamilyId, budgetMonth)}
                />
              )}

              {section === 'family' && (
                <FamilyProfilesSection
                  families={families}
                  activeFamilyId={activeFamilyId}
                  members={members}
                  selectedMemberIds={selectedMemberIds}
                  onSelectFamily={(id) => setActiveFamilyId(id)}
                  onToggleMember={(id) => handleChangeSelectedMemberIds(toggleMemberSelection(selectedMemberIds, id))}
                  onSelectAllMembers={() => handleChangeSelectedMemberIds(selectAllMembers(members))}
                  onClearSelectedMembers={() => handleChangeSelectedMemberIds(clearMemberSelection())}
                  onDataChanged={loadAllWorkspace}
                />
              )}

              {section === 'analysis' && (
                <FoodAnalysisSection
                  report={latestReport}
                  activeFamilyId={activeFamilyId}
                  members={members}
                  selectedMember={selectedMember}
                  selectedMemberIds={selectedMemberIds}
                  currency={currency}
                  onNavigate={navigateTo}
                  onAddToComparison={handleAddToComparison}
                  onPurchaseSaved={() => loadFamilyScopedData(activeFamilyId, budgetMonth)}
                  onReanalyzeForMember={handleReanalyzeForMember}
                />
              )}

              {section === 'alternatives' && (
                <AlternativesSection
                  report={latestReport}
                  selectedMember={selectedMember}
                  selectedMembers={selectedMembers}
                  selectedMemberIds={selectedMemberIds}
                  onUpdateAlternatives={handleUpdateAlternatives}
                  onAddToComparison={handleAddToComparison}
                  onInspectBarcode={handleInspectBarcode}
                  onNavigate={navigateTo}
                />
              )}

              {section === 'compare' && (
                <ComparisonSection
                  products={comparisonProducts}
                  members={members}
                  selectedMemberId={selectedMember?.id ?? null}
                  selectedMemberIds={selectedMemberIds}
                  currency={currency}
                  onAddProduct={handleAddToComparison}
                  onRemoveProduct={(id) =>
                    setComparisonProducts((prev) => prev.filter((p) => p.id !== id))
                  }
                  onUpdateProductPrice={(id, price) =>
                    setComparisonProducts((prev) =>
                      prev.map((p) => (p.id === id ? { ...p, userPrice: price } : p))
                    )
                  }
                  onSelectMember={(id) => handleChangeSelectedMemberIds(id ? [id] : [])}
                  onChangeSelectedMemberIds={handleChangeSelectedMemberIds}
                />
              )}

              {section === 'purchases' && (
                <PurchaseHistorySection
                  activeFamilyId={activeFamilyId}
                  members={members}
                  purchases={purchases}
                  currency={currency}
                  onDataChanged={() => loadFamilyScopedData(activeFamilyId, budgetMonth)}
                />
              )}

              {section === 'budget' && (
                <BudgetManagementSection
                  activeFamilyId={activeFamilyId}
                  month={budgetMonth}
                  budgetSummary={budgetSummary}
                  currency={currency}
                  onChangeMonth={(m) => setBudgetMonth(m)}
                  onBudgetUpdated={() => loadFamilyScopedData(activeFamilyId, budgetMonth)}
                />
              )}

              {section === 'settings' && (
                <SettingsSection
                  user={user}
                  families={families}
                  health={health}
                  onUserUpdated={(updated) => {
                    setUser(updated);
                    if (activeFamilyId) {
                      void loadFamilyScopedData(activeFamilyId, budgetMonth);
                    }
                  }}
                  onFamiliesChanged={loadAllWorkspace}
                />
              )}
                </div>
              </Suspense>
            </ErrorBoundary>
          )}
        </main>

        {/* Mobile Bottom Tab Bar */}
        <nav
          aria-label="Quick mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/90 backdrop-blur-md border-t border-[var(--color-surface-200)] px-2 py-1 flex items-center justify-around shadow-dropdown"
        >
          {MOBILE_PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigateTo(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center py-1.5 px-3 rounded-xl transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--color-primary-700)] font-semibold'
                    : 'text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-0 w-6 h-0.5 rounded-full transition-all duration-200 ${
                    active ? 'bg-[var(--color-primary-600)] opacity-100' : 'opacity-0'
                  }`}
                />
                <Icon className={`w-5 h-5 transition-transform duration-150 ${active ? 'scale-105' : ''}`} />
                <span className="text-[10px] mt-0.5 tracking-tight">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="More sections"
            className={`relative flex flex-col items-center justify-center py-1.5 px-3 rounded-xl transition-colors cursor-pointer ${
              isMoreSectionActive
                ? 'text-[var(--color-primary-700)] font-semibold'
                : 'text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 w-6 h-0.5 rounded-full transition-all duration-200 ${
                isMoreSectionActive ? 'bg-[var(--color-primary-600)] opacity-100' : 'opacity-0'
              }`}
            />
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[10px] mt-0.5 tracking-tight">More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
