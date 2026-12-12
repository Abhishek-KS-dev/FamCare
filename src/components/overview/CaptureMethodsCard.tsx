/**
 * Capture workflow launcher card on the Overview dashboard providing direct entry buttons
 * for Barcode Scanner, OCR Label Scanner, and Manual & Quick Entry.
 * Rendered by `OverviewSection.tsx`; depends on `lucide-react` icons and `NavSection`.
 */
import { ArrowRight, FileSearch, ScanBarcode, Utensils } from 'lucide-react';
import type { NavSection } from './helpers.ts';

interface CaptureMethodsCardProps {
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the 3-card launcher for starting a barcode scan, OCR scan, or manual/IFCT entry.
 *
 * @param props - Section navigation callback.
 * @returns Capture methods card JSX element.
 */
export function CaptureMethodsCard({ onNavigate }: CaptureMethodsCardProps) {
  return (
    <div className="card p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)]">
            Capture Methods
          </p>
          <h2 className="font-display text-lg font-bold text-[var(--color-surface-900)]">
            Identify & Analyze a Food Product
          </h2>
          <p className="text-sm text-[var(--color-surface-600)] mt-0.5">
            Choose how to inspect an item. Every path routes through the central Food Intelligence Agent.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('scan')}
          className="text-left p-5 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-card transition-all cursor-pointer group"
        >
          <div className="w-9 h-9 rounded-lg bg-[var(--color-primary-50)] text-[var(--color-primary-700)] border border-[var(--color-primary-100)] flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
            <ScanBarcode className="w-5 h-5" />
          </div>
          <p className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center justify-between">
            <span>Barcode Scanner</span>
            <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all" />
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-surface-600)] leading-relaxed">
            Scan a packaged product barcode with your camera or type the code to inspect verified Open Food Facts data.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ocr')}
          className="text-left p-5 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-card transition-all cursor-pointer group"
        >
          <div className="w-9 h-9 rounded-lg bg-[var(--color-accent-50)] text-[var(--color-accent-700)] border border-[var(--color-accent-200)] flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
            <FileSearch className="w-5 h-5" />
          </div>
          <p className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center justify-between">
            <span>OCR Label Scanner</span>
            <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all" />
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-surface-600)] leading-relaxed">
            Upload or photograph nutrition and ingredient panels, then review extracted fields before safety screening.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('manual')}
          className="text-left p-5 rounded-xl border border-[var(--color-surface-200)] bg-[var(--color-surface-50)]/60 hover:bg-white hover:border-[var(--color-primary-300)] hover:shadow-card transition-all cursor-pointer group"
        >
          <div className="w-9 h-9 rounded-lg bg-[var(--color-success-50)] text-[var(--color-success-700)] border border-[var(--color-success-200)] flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
            <Utensils className="w-5 h-5" />
          </div>
          <p className="font-display text-sm font-bold text-[var(--color-surface-900)] flex items-center justify-between">
            <span>Manual & Quick Entry</span>
            <ArrowRight className="w-4 h-4 text-[var(--color-surface-400)] group-hover:text-[var(--color-primary-700)] group-hover:translate-x-0.5 transition-all" />
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-surface-600)] leading-relaxed">
            Log unpackaged staples, fresh produce, or natural-language phrases with IFCT 2017 nutritional lookups.
          </p>
        </button>
      </div>
    </div>
  );
}
