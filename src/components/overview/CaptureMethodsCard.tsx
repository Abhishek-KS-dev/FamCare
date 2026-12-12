/**
 * Quick Actions launcher for Barcode Scanner, OCR Label Scanner, and Manual & Quick Entry.
 * Renders a single compact horizontal row of 3 icon buttons on mobile (< md) and a
 * clean Quick Actions card (4 columns in Row 4) on desktop (lg+).
 */
import { ArrowRight, FileSearch, ScanBarcode, Utensils } from 'lucide-react';
import type { NavSection } from './helpers.ts';

interface CaptureMethodsCardProps {
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders compact Quick Actions for Barcode, OCR, and Manual Entry.
 */
export function CaptureMethodsCard({ onNavigate }: CaptureMethodsCardProps) {
  const actions: Array<{
    id: NavSection;
    shortLabel: string;
    title: string;
    subtitle: string;
    icon: typeof ScanBarcode;
    tone: string;
  }> = [
    {
      id: 'scan',
      shortLabel: 'Barcode',
      title: 'Barcode Scanner',
      subtitle: 'Scan or enter UPC/EAN',
      icon: ScanBarcode,
      tone: 'bg-[var(--color-primary-50)] text-[var(--color-primary-700)] border-[var(--color-primary-100)]',
    },
    {
      id: 'ocr',
      shortLabel: 'OCR',
      title: 'OCR Label Scanner',
      subtitle: 'Photo ingredients & facts',
      icon: FileSearch,
      tone: 'bg-[var(--color-accent-50)] text-[var(--color-accent-700)] border-[var(--color-accent-200)]',
    },
    {
      id: 'manual',
      shortLabel: 'Manual',
      title: 'Manual & Quick Entry',
      subtitle: 'Voice list or IFCT lookup',
      icon: Utensils,
      tone: 'bg-[var(--color-success-50)] text-[var(--color-success-700)] border-[var(--color-success-200)]',
    },
  ];

  return (
    <>
      {/* Mobile (< md): single horizontal row of 3 compact icon buttons */}
      <div className="grid grid-cols-3 gap-2 md:hidden" aria-label="Quick capture actions">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => onNavigate(action.id)}
              className="card-hover p-2.5 min-h-[44px] flex flex-col items-center justify-center gap-1.5 text-center active:scale-[0.97] transition-all cursor-pointer"
            >
              <span
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${action.tone}`}
              >
                <Icon className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-semibold text-[var(--color-surface-800)] leading-tight">
                {action.shortLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tablet & Desktop (md+): compact Quick Actions card */}
      <div className="hidden md:flex flex-col card p-5 h-full justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-primary-700)]">
            Quick Actions
          </p>
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            Check a Food Item
          </h2>
        </div>

        <div className="space-y-2.5 flex-1 flex flex-col justify-center">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => onNavigate(action.id)}
                className="w-full text-left p-3 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-xs active:scale-[0.99] transition-all cursor-pointer group flex items-center gap-3 min-h-[44px]"
              >
                <span
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${action.tone}`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[var(--color-surface-900)] truncate">
                    {action.title}
                  </p>
                  <p className="text-[11px] text-[var(--color-surface-500)] truncate">
                    {action.subtitle}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
