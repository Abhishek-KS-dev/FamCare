/**
 * Hero greeting banner at the top of the Overview dashboard showing the active household name,
 * currently screened member summary, and quick Scan/Log buttons.
 * Rendered by `OverviewSection.tsx`; depends on `FamilyMemberRecord` types and `./helpers.ts`.
 */
import { ScanBarcode, Utensils } from 'lucide-react';
import type { FamilyMemberRecord } from '../../services/api.ts';
import { getGreeting, type NavSection } from './helpers.ts';

interface OverviewHeroCardProps {
  familyName: string;
  selectedMember: FamilyMemberRecord | null;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the top greeting banner with active screening context and quick action buttons.
 *
 * @param props - Household name, selected member, and section navigation callback.
 * @returns Hero banner JSX element.
 */
export function OverviewHeroCard({ familyName, selectedMember, onNavigate }: OverviewHeroCardProps) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f766e] via-[#0d9488] to-[#059669] p-6 sm:p-8 text-white shadow-card">
      <div className="absolute -right-12 -top-12 w-60 h-60 rounded-full bg-white/10 blur-2xl pointer-events-none" />
      <div className="absolute -bottom-10 right-1/4 w-44 h-44 rounded-full bg-[var(--color-accent-400)]/15 blur-2xl pointer-events-none" />

      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold tracking-wide uppercase text-teal-50">
            <span>{familyName}</span>
            <span aria-hidden="true">·</span>
            <span>Household Workspace</span>
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight [text-wrap:balance]">
            {getGreeting()}, welcome to your family nutrition hub
          </h1>
          <p className="text-sm text-teal-50/90 leading-relaxed">
            {selectedMember ? (
              <>
                Currently screening foods for{' '}
                <span className="font-semibold text-white underline decoration-white/40 underline-offset-2">
                  {selectedMember.name}
                </span>
                {selectedMember.allergies.length > 0
                  ? ` (${selectedMember.allergies.length} allergy rule${selectedMember.allergies.length > 1 ? 's' : ''} active).`
                  : '.'}
              </>
            ) : (
              'Select a family member in the header to enable automatic allergy and dietary compatibility screening.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('scan')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-teal-50 text-[#0f766e] text-sm font-semibold rounded-xl shadow-sm whitespace-nowrap cursor-pointer"
          >
            <ScanBarcode className="w-4 h-4" />
            <span>Scan Barcode</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('manual')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/15 hover:bg-white/25 text-white border border-white/25 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
          >
            <Utensils className="w-4 h-4" />
            <span>Log Food</span>
          </button>
        </div>
      </div>
    </div>
  );
}
