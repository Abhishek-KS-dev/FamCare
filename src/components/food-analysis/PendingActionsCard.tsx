/**
 * Confirmation / Rejection cards for agent-proposed write actions (`log_purchase` and
 * `add_to_shopping_list`). Enforces Constraint 3 on the client by requiring an explicit click
 * on Confirm before calling `POST /api/agent/actions/:id/confirm`.
 * Rendered by `FoodAnalysisSection.tsx`; depends on `src/services/api.ts`.
 */
import { Check, ListPlus, Loader2, ShoppingBag, X } from 'lucide-react';
import { useState } from 'react';
import { api, type PendingActionRecord } from '../../services/api.ts';

interface PendingActionsCardProps {
  actions: PendingActionRecord[];
  onPurchaseSaved?: () => Promise<void>;
}

/**
 * Renders interactive Confirm / Reject cards for each pending agent write proposal.
 *
 * @param props - Array of `PendingActionRecord` items and optional purchase refresh callback.
 * @returns Card list JSX element, or `null` when no actions exist.
 */
export function PendingActionsCard({ actions, onPurchaseSaved }: PendingActionsCardProps) {
  const [statuses, setStatuses] = useState<Record<string, PendingActionRecord['status']>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (actions.length === 0) return null;

  const handleDecision = async (action: PendingActionRecord, decision: 'confirm' | 'reject') => {
    setError(null);
    setBusyId(action.id);
    try {
      if (decision === 'confirm') {
        const res = await api.confirmAgentAction(action.id);
        setStatuses((prev) => ({ ...prev, [action.id]: res.action.status }));
        if (res.executed.purchase && onPurchaseSaved) {
          await onPurchaseSaved();
        }
      } else {
        const res = await api.rejectAgentAction(action.id);
        setStatuses((prev) => ({ ...prev, [action.id]: res.action.status }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update action status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="card p-5 space-y-3.5 border-[var(--color-primary-200)] bg-[var(--color-primary-50)]/30">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            Proposed Agent Actions
          </h2>
          <p className="text-xs text-[var(--color-surface-600)]">
            Nothing is saved automatically. Confirm or reject each proposed action below.
          </p>
        </div>
        <span className="badge badge-accent font-mono tabular-nums">{actions.length} item(s)</span>
      </div>

      {error && (
        <p role="alert" className="text-xs text-[var(--color-danger-700)] bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] rounded-xl p-2.5">
          {error}
        </p>
      )}

      <div className="space-y-2.5">
        {actions.map((action) => {
          const currentStatus = statuses[action.id] ?? action.status;
          const isPending = currentStatus === 'pending';
          const isBusy = busyId === action.id;

          return (
            <div
              key={action.id}
              className="p-3.5 rounded-xl bg-white border border-[var(--color-surface-200)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[var(--color-primary-50)] text-[var(--color-primary-700)] flex items-center justify-center shrink-0">
                  {action.type === 'log_purchase' ? (
                    <ShoppingBag className="w-4 h-4" />
                  ) : (
                    <ListPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-[var(--color-surface-900)]">{action.title}</p>
                    <span
                      className={`badge text-[10px] py-0 px-2 ${
                        currentStatus === 'confirmed'
                          ? 'badge-success'
                          : currentStatus === 'rejected'
                            ? 'badge-danger'
                            : 'badge-warning'
                      }`}
                    >
                      {currentStatus === 'confirmed'
                        ? 'Confirmed & Saved'
                        : currentStatus === 'rejected'
                          ? 'Rejected'
                          : 'Awaiting Confirmation'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--color-surface-600)]">{action.description}</p>
                </div>
              </div>

              {isPending && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDecision(action, 'confirm')}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Confirm</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDecision(action, 'reject')}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
