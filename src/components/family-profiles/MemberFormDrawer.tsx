/**
 * Accessible right-side slide-over drawer rendered via a React portal into `document.body`
 * so it sits above the sticky header, sidebar, and section transitions without clipping.
 * Provides a sticky header, scrollable body, sticky footer, focus trapping, body scroll lock,
 * focus restoration on close, and Escape/backdrop dismissal.
 */
import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface MemberFormDrawerProps {
  open: boolean;
  title: string;
  disabled?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Renders an accessible full-height right-side slide-over drawer (`fixed inset-y-0 right-0`)
 * inside `document.body` (`z-[70]`) with a `z-[60]` backdrop covering the entire viewport.
 *
 * @param props - Open flag, accessible dialog title, saving lock flag, close handler, sticky footer, and body children.
 * @returns Portaled dialog JSX when `open` is true, or `null` when closed.
 */
export function MemberFormDrawer({
  open,
  title,
  disabled = false,
  onClose,
  footer,
  children,
}: MemberFormDrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const firstInput = panel.querySelector<HTMLElement>('input, textarea, select, button');
      (firstInput || panel).focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      // Yield to nested confirmation modals if one is open above the drawer.
      if (document.querySelector('[data-confirm-modal="true"]')) {
        return;
      }

      if (e.key === 'Escape') {
        if (!disabled) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || !panelRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !panelRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [open, disabled]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      {/* Full-viewport blurred backdrop covering sticky header (z-30) and sidebar */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm backdrop-fade-enter"
        onClick={() => {
          if (!disabled) onClose();
        }}
      />

      {/* Centered dialog on md+ / full-screen sheet on mobile (< md) */}
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-0 md:p-4 pointer-events-none">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="pointer-events-auto w-full h-full max-h-none rounded-none md:h-auto md:max-w-2xl md:max-h-[90vh] md:rounded-2xl bg-white md:border md:border-[var(--color-surface-200)] shadow-2xl flex flex-col outline-none overflow-hidden dialog-scale-enter"
        >
          {/* Sticky Dialog Header */}
          <div className="shrink-0 flex items-center justify-between gap-3 px-4 md:px-6 py-4 border-b border-[var(--color-surface-200)] bg-white">
            <h2 id={titleId} className="font-display text-base font-bold text-[var(--color-surface-900)] truncate">
              {title}
            </h2>
            <button
              type="button"
              disabled={disabled}
              onClick={onClose}
              aria-label="Close member form"
              className="p-1.5 rounded-lg text-[var(--color-surface-500)] hover:text-[var(--color-surface-900)] hover:bg-[var(--color-surface-100)] cursor-pointer disabled:opacity-50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Dialog Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 py-4 md:py-5">{children}</div>

          {/* Sticky Dialog Footer with mobile safe-area padding */}
          {footer && (
            <div className="shrink-0 px-4 md:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] md:py-3.5 border-t border-[var(--color-surface-200)] bg-[var(--color-surface-50)]">
              {footer}
            </div>
          )}
        </div>
      </div>
    </>,
    document.body
  );
}
