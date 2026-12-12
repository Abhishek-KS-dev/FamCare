/**
 * Reusable accessible confirmation modal dialog for destructive actions (such as deleting
 * a family group, family member profile, or purchase ledger entry). Supports Escape-key
 * dismissal, backdrop click cancel, and async loading states.
 */
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Displays a modal confirmation dialog above the workspace with `Cancel` and destructive
 * `Delete` actions, keyboard `Escape` support, and disabled loading feedback while deleting.
 *
 * @param props - Visibility flag, title/description copy, loading flag, and confirm/cancel handlers.
 * @returns Modal dialog JSX when `open` is true, or `null` when closed.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // Close the dialog when the user presses Escape unless an async delete is already in flight.
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-[var(--color-surface-900)]/40 backdrop-blur-xs"
        onClick={() => {
          if (!loading) onCancel();
        }}
      />
      <div
        role="dialog"
        data-confirm-modal="true"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        className="relative z-10 w-full max-w-md card p-6 space-y-4 dropdown-enter"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-[var(--color-danger-700)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 id="confirm-dialog-title" className="font-display text-base font-bold text-[var(--color-surface-900)]">
                {title}
              </h2>
              <p id="confirm-dialog-desc" className="mt-1 text-xs text-[var(--color-surface-600)] leading-relaxed">
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1.5 text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] hover:bg-[var(--color-surface-100)] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--color-surface-100)]">
          <button type="button" disabled={loading} onClick={onCancel} className="btn-secondary text-xs py-2 px-4">
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--color-danger-600)] hover:bg-[var(--color-danger-700)] rounded-lg transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{loading ? 'Deleting...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
