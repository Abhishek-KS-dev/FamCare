/**
 * Hero greeting banner at the top of the Overview dashboard showing the active household name,
 * factual insight line, compact mobile screening status, and quick Scan/Log buttons.
 * Rendered by `OverviewSection.tsx`.
 */
import { RefreshCw, ScanBarcode, Utensils } from 'lucide-react';
import type { FamilyMemberRecord } from '../../services/api.ts';
import {
  formatOverviewScreeningLine,
  getGreeting,
  type NavSection,
} from './helpers.ts';

interface OverviewHeroCardProps {
  familyName: string;
  membersCount: number;
  selectedMembers: FamilyMemberRecord[];
  insightLine: string | null;
  onNavigate: (section: NavSection) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * Renders the compact mobile / bento desktop hero banner with greeting, factual insight line,
 * mobile screening status line, and primary Scan + secondary Log Food actions.
 */
export function OverviewHeroCard({
  familyName,
  membersCount,
  selectedMembers,
  insightLine,
  onNavigate,
  onRefresh,
  refreshing = false,
}: OverviewHeroCardProps) {
  const screeningLine = formatOverviewScreeningLine(selectedMembers, membersCount);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f766e] via-[#0d9488] to-[#059669] p-4 sm:p-6 lg:p-7 text-white shadow-card h-full flex flex-col justify-between">
      <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" />
      <div className="absolute -bottom-10 right-1/4 w-40 h-40 rounded-full bg-[var(--color-accent-400)]/15 blur-2xl pointer-events-none" />

      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] sm:text-[11px] font-semibold tracking-wide uppercase text-teal-50">
              <span>{familyName}</span>
              <span aria-hidden="true">·</span>
              <span>Household</span>
            </span>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Refresh overview data"
                className="sm:hidden min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          <h1 className="font-display text-lg sm:text-2xl lg:text-[26px] font-bold text-white leading-tight [text-wrap:balance]">
            {getGreeting()}, welcome to FamCare
          </h1>

          {insightLine && (
            <p className="text-xs sm:text-sm text-teal-50/95 font-medium leading-snug">
              {insightLine}
            </p>
          )}

          {/* Mobile-only one-line screening status (desktop shows the Screening card right beside Hero) */}
          <div className="lg:hidden pt-0.5 flex items-center gap-2 text-xs text-teal-50">
            <span className="truncate font-medium">{screeningLine}</span>
            {selectedMembers.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('family')}
                className="font-semibold text-white underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                Tap to select
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('scan')}
            className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-white hover:bg-teal-50 active:scale-[0.98] transition-all text-[#0f766e] text-xs sm:text-sm font-semibold rounded-xl shadow-sm whitespace-nowrap cursor-pointer"
          >
            <ScanBarcode className="w-4 h-4 shrink-0" />
            <span>Scan Barcode</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('manual')}
            className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-white/15 hover:bg-white/25 active:scale-[0.98] transition-all text-white border border-white/25 text-xs sm:text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
          >
            <Utensils className="w-4 h-4 shrink-0" />
            <span>Log Food</span>
          </button>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh overview data"
              title="Refresh overview"
              className="hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 cursor-pointer disabled:opacity-60 transition-all"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
