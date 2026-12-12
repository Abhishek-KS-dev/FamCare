/**
 * Multi-select header screening dropdown allowing the user to pick one, several, all, or
 * zero family members for product compatibility checks. Keyboard navigable (`ArrowUp`,
 * `ArrowDown`, `Escape`) and responsive down to 390px mobile headers.
 */
import { Check, ChevronDown, UserRound, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { FamilyMemberRecord } from '../services/api.ts';
import { getInitials } from './family-profiles/constants.ts';
import {
  clearMemberSelection,
  formatScreeningTriggerLabel,
  selectAllMembers,
  toggleMemberSelection,
} from '../utils/memberSelection.ts';

interface HeaderMemberSelectorProps {
  members: FamilyMemberRecord[];
  selectedMemberIds: string[];
  onChangeSelectedIds: (nextIds: string[]) => void;
}

/**
 * Renders the `"Screening:"` multi-select dropdown in the sticky header.
 *
 * @param props - Active family members, selected IDs, and selection update callback.
 * @returns JSX element for the header multi-member selector.
 */
export function HeaderMemberSelector({
  members,
  selectedMemberIds,
  onChangeSelectedIds,
}: HeaderMemberSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  const safeMembers = Array.isArray(members) ? members : [];
  const safeSelectedIds = Array.isArray(selectedMemberIds) ? selectedMemberIds : [];
  const selectedMembers = safeMembers.filter((m) => safeSelectedIds.includes(m.id));
  const triggerLabel = formatScreeningTriggerLabel(selectedMembers, safeMembers.length);
  const allSelected = safeMembers.length > 0 && selectedMembers.length === safeMembers.length;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' && !open) {
      e.preventDefault();
      setOpen(true);
    }
  };

  const handlePopupKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const options = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="option"]:not(:disabled)')
    );
    if (options.length === 0) return;
    e.preventDefault();
    const currentIdx = options.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx =
      e.key === 'ArrowDown'
        ? currentIdx < options.length - 1
          ? currentIdx + 1
          : 0
        : currentIdx > 0
          ? currentIdx - 1
          : options.length - 1;
    options[nextIdx]?.focus();
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        id="active-member-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className="flex items-center gap-1.5 sm:gap-2 pl-1.5 pr-2.5 py-1.5 bg-white hover:bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] hover:border-[var(--color-primary-300)] rounded-full shadow-xs transition-all cursor-pointer max-w-[165px] sm:max-w-[260px]"
      >
        {selectedMembers.length === 0 ? (
          <span className="w-6 h-6 rounded-full bg-[var(--color-surface-100)] text-[var(--color-surface-500)] flex items-center justify-center shrink-0">
            <UserRound className="w-3.5 h-3.5" />
          </span>
        ) : selectedMembers.length === 1 ? (
          <span className="w-6 h-6 rounded-full bg-[var(--color-primary-100)] text-[var(--color-primary-800)] border border-[var(--color-primary-200)] text-[11px] font-bold flex items-center justify-center shrink-0">
            {getInitials(selectedMembers[0].name)}
          </span>
        ) : (
          <span className="w-6 h-6 rounded-full bg-[var(--color-primary-700)] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
            {selectedMembers.length}
          </span>
        )}

        <span className="hidden md:inline text-[11px] font-medium text-[var(--color-surface-500)] whitespace-nowrap">
          Screening:
        </span>
        <span className="text-xs font-semibold text-[var(--color-surface-900)] truncate">
          {triggerLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--color-surface-400)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-multiselectable="true"
          aria-label="Select family members for screening"
          onKeyDown={handlePopupKeyDown}
          className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] bg-white border border-[var(--color-surface-200)] rounded-2xl shadow-dropdown py-1.5 z-50 dropdown-enter"
        >
          <div className="px-3.5 py-2 border-b border-[var(--color-surface-100)] flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-surface-500)]">
              Screening ({selectedMembers.length}/{members.length})
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={members.length === 0 || allSelected}
                onClick={() => onChangeSelectedIds(selectAllMembers(members))}
                className="text-[11px] font-semibold text-[var(--color-primary-700)] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
              >
                All members
              </button>
              <span className="text-[var(--color-surface-300)]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                disabled={selectedMembers.length === 0}
                onClick={() => onChangeSelectedIds(clearMemberSelection())}
                className="text-[11px] font-semibold text-[var(--color-surface-600)] hover:text-[var(--color-danger-700)] disabled:opacity-40 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {members.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-[var(--color-surface-500)] flex items-center gap-2">
                <Users className="w-4 h-4 shrink-0" />
                <span>No family members added yet.</span>
              </div>
            ) : (
              members.map((m) => {
                const isSelected = selectedMemberIds.includes(m.id);
                const alertCount =
                  m.allergies.length +
                  m.dietaryRestrictions.length +
                  (Array.isArray(m.conditions) ? m.conditions.length : 0);
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() =>
                      onChangeSelectedIds(toggleMemberSelection(selectedMemberIds, m.id))
                    }
                    className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--color-primary-50)]/80 text-[var(--color-primary-900)] font-semibold'
                        : 'text-[var(--color-surface-700)] hover:bg-[var(--color-surface-50)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-[var(--color-primary-700)] border-[var(--color-primary-700)] text-white'
                          : 'bg-white border-[var(--color-surface-300)]'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </span>

                    <span
                      className={`w-7 h-7 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-[var(--color-primary-600)] text-white border-[var(--color-primary-600)]'
                          : 'bg-[var(--color-accent-50)] text-[var(--color-accent-800)] border-[var(--color-accent-200)]'
                      }`}
                    >
                      {getInitials(m.name)}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate">{m.name}</p>
                      <p className="text-[10px] text-[var(--color-surface-500)] font-normal truncate">
                        {alertCount > 0
                          ? `${alertCount} profile rule${alertCount > 1 ? 's' : ''} active`
                          : 'No dietary rules'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
