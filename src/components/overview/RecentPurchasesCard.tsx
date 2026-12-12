/**
 * Recent Activity card displaying up to 5 latest household food purchases:
 * compact 2-line list with zero horizontal scroll on mobile (< md), and a clean
 * aligned table with tabular numbers on desktop (md+).
 */
import { ShoppingBag } from 'lucide-react';
import type { PurchaseRecord } from '../../services/api.ts';
import { formatCurrency, formatDateShort } from '../../utils/format.ts';
import type { NavSection } from './helpers.ts';

interface RecentPurchasesCardProps {
  purchases: PurchaseRecord[];
  currency: string;
  onNavigate: (section: NavSection) => void;
}

/**
 * Renders the Recent Activity purchases list (mobile) / table (desktop) or a friendly empty state.
 */
export function RecentPurchasesCard({
  purchases,
  currency,
  onNavigate,
}: RecentPurchasesCardProps) {
  const recent = purchases.slice(0, 5);

  return (
    <div className="card overflow-hidden h-full flex flex-col">
      <div className="px-4 sm:px-6 py-3 sm:py-4 bg-gradient-to-r from-[var(--color-surface-50)] to-transparent border-b border-[var(--color-surface-200)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-sm sm:text-base font-bold text-[var(--color-surface-900)]">
            Recent Activity
          </h2>
          <p className="hidden sm:block text-xs text-[var(--color-surface-500)]">
            Latest household food purchases logged
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('purchases')}
          className="min-h-[44px] sm:min-h-0 px-2 -mr-2 text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer inline-flex items-center"
        >
          View all purchases
        </button>
      </div>

      {recent.length === 0 ? (
        <div className="p-6 sm:p-10 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
          <div className="w-10 h-10 rounded-xl bg-[var(--color-surface-100)] text-[var(--color-surface-500)] flex items-center justify-center">
            <ShoppingBag className="w-5 h-5" strokeWidth={1.6} />
          </div>
          <p className="text-sm font-medium text-[var(--color-surface-800)]">
            No recent purchases yet
          </p>
          <p className="text-xs text-[var(--color-surface-500)] max-w-xs">
            Analyze a product and save it to track household spending.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile (< md): compact 2-line list, zero horizontal scroll */}
          <ul className="divide-y divide-[var(--color-surface-100)] md:hidden">
            {recent.map((p) => (
              <li key={p.id} className="px-4 py-3 space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-semibold text-[var(--color-surface-900)] truncate">
                    {p.productName}
                  </p>
                  <span className="font-mono tabular-nums text-sm font-bold text-[var(--color-surface-900)] shrink-0">
                    {formatCurrency(p.totalPrice, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--color-surface-500)]">
                  <span className="truncate">
                    {p.category} · Qty <span className="font-mono tabular-nums">{p.quantity}</span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {formatDateShort(p.purchasedAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop & Tablet (md+): aligned table with tabular numbers */}
          <div className="hidden md:block overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-surface-200)] text-xs font-semibold text-[var(--color-surface-600)]">
                  <th className="py-3 px-6">Product</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-6 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-surface-100)] text-sm">
                {recent.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-[var(--color-surface-50)]/60">
                    <td className="py-3 px-6 font-medium text-[var(--color-surface-900)] max-w-[220px] truncate">
                      {p.productName}
                      {p.brand && (
                        <span className="font-normal text-[var(--color-surface-500)]"> · {p.brand}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="badge text-[11px] font-medium">{p.category}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--color-surface-600)] whitespace-nowrap">
                      {p.familyMemberName || 'Household'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--color-surface-600)] whitespace-nowrap">
                      {p.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[var(--color-surface-900)] whitespace-nowrap">
                      {formatCurrency(p.totalPrice, currency)}
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-[var(--color-surface-500)] whitespace-nowrap">
                      {formatDateShort(p.purchasedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
