/**
 * Recent Activity card displaying a compact table of the 5 latest household food purchases on Overview.
 * Rendered by `OverviewSection.tsx`; depends on `PurchaseRecord` types and `src/utils/format.ts`.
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
 * Renders the Recent Activity purchases table (up to 5 items) or an empty-state placeholder.
 *
 * @param props - Household purchases list, currency code, and section navigation callback.
 * @returns Recent purchases card JSX element.
 */
export function RecentPurchasesCard({
  purchases,
  currency,
  onNavigate,
}: RecentPurchasesCardProps) {
  return (
    <div className="card overflow-hidden">
      <div className="px-6 py-4 border-b border-[var(--color-surface-200)] flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">Recent Activity</h2>
          <p className="text-xs text-[var(--color-surface-500)]">Latest household food purchases logged</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('purchases')}
          className="text-xs font-semibold text-[var(--color-primary-700)] hover:underline whitespace-nowrap cursor-pointer"
        >
          View All Purchases
        </button>
      </div>

      {purchases.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <ShoppingBag className="w-8 h-8 text-[var(--color-surface-400)] mx-auto" strokeWidth={1.5} />
          <p className="text-sm font-medium text-[var(--color-surface-800)]">No recent purchases yet</p>
          <p className="text-xs text-[var(--color-surface-500)]">
            Analyze a product and save it to track household spending.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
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
              {purchases.slice(0, 5).map((p) => (
                <tr key={p.id} className="transition-colors">
                  <td className="py-3.5 px-6 font-medium text-[var(--color-surface-900)]">
                    {p.productName}
                    {p.brand && (
                      <span className="font-normal text-[var(--color-surface-500)]"> · {p.brand}</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="badge text-[11px] font-medium">{p.category}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[var(--color-surface-600)]">
                    {p.familyMemberName || 'Household'}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[var(--color-surface-600)]">
                    {p.quantity}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[var(--color-surface-900)]">
                    {formatCurrency(p.totalPrice, currency)}
                  </td>
                  <td className="py-3.5 px-6 text-right font-mono tabular-nums text-xs text-[var(--color-surface-500)]">
                    {formatDateShort(p.purchasedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
