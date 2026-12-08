/**
 * Household Purchase History screen showing saved food purchases, search and family-member
 * filtering, running total cost, a collapsible add-purchase form, and row deletion.
 * Connects to `api.createPurchase` and `api.deletePurchase` and triggers `onDataChanged`.
 */
import { Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { api, type FamilyMemberRecord, type PurchaseRecord } from '../services/api.ts';
import { formatCurrency, formatDateShort, formatSourceLabel } from '../utils/format.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface PurchaseHistorySectionProps {
  activeFamilyId: string;
  members: FamilyMemberRecord[];
  purchases: PurchaseRecord[];
  currency: string;
  onDataChanged: () => Promise<void>;
}

/**
 * Displays the household food purchase ledger with live search, member filters,
 * an inline add-purchase form, and delete actions. Depends on `purchases` and `members`
 * state passed from `App.tsx`, plus `api.createPurchase` and `api.deletePurchase`.
 *
 * @param props - Active family ID, family members, purchase rows, currency code, and refresh callback.
 * @returns JSX element for the Purchase History screen.
 */
export function PurchaseHistorySection({
  activeFamilyId,
  members,
  purchases,
  currency,
  onDataChanged,
}: PurchaseHistorySectionProps) {
  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [showAddForm, setShowAddForm] = useState(false);

  // New purchase form fields
  const [productName, setProductName] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('Groceries');
  const [familyMemberId, setFamilyMemberId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [purchasedAt, setPurchasedAt] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeletePurchase, setPendingDeletePurchase] = useState<PurchaseRecord | null>(null);
  const [deletingPurchase, setDeletingPurchase] = useState(false);

  // Filter purchases by selected family member scope and case-insensitive search query.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (memberFilter === 'household' && p.familyMemberId !== null) return false;
      if (memberFilter !== 'all' && memberFilter !== 'household' && p.familyMemberId !== memberFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.productName.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [purchases, search, memberFilter]);

  // Sum matching purchase prices rounded to 2 decimal places to avoid floating-point drift.
  const filteredTotal = useMemo(
    () => Math.round(filtered.reduce((acc, p) => acc + p.totalPrice, 0) * 100) / 100,
    [filtered]
  );

  /**
   * Validates and submits a new manual purchase entry to the backend ledger,
   * resets the form fields, and triggers a household data reload.
   *
   * @param e - Form submit event.
   * @returns Promise that resolves once saving finishes.
   */
  const handleAddPurchase = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const qty = Number(quantity);
    const price = Number(unitPrice);
    if (!productName.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      setError('Please enter a product name, quantity > 0, and valid unit price.');
      return;
    }

    setSaving(true);
    try {
      await api.createPurchase({
        familyId: activeFamilyId,
        familyMemberId: familyMemberId || null,
        productName: productName.trim(),
        brand: brand.trim() || null,
        category: category.trim() || 'Uncategorized',
        source: 'manual_entry',
        quantity: qty,
        unitPrice: price,
        // Anchor local date at noon (12:00:00) so UTC conversion does not shift the calendar day.
        purchasedAt: purchasedAt ? new Date(`${purchasedAt}T12:00:00`).toISOString() : undefined,
      });
      setProductName('');
      setBrand('');
      setUnitPrice('');
      setQuantity('1');
      setShowAddForm(false);
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save purchase.');
    } finally {
      setSaving(false);
    }
  };

  /**
   * Removes a purchase record by ID via `api.deletePurchase` and refreshes totals.
   *
   * @param id - Unique purchase record ID to delete.
   * @returns Promise that resolves after deletion and reload complete.
   */
  const handleDelete = async (id: string) => {
    setDeletingPurchase(true);
    try {
      await api.deletePurchase(id);
      setPendingDeletePurchase(null);
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete purchase record.');
    } finally {
      setDeletingPurchase(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
            Household Food Ledger
          </p>
          <h1 className="section-title">Purchase History</h1>
          <p className="mt-1 text-sm text-[var(--color-surface-600)]">
            Review saved food purchases, quantities, and unit costs linked to your monthly household budget.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="btn-primary text-xs py-2.5 px-4 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{showAddForm ? 'Close Form' : 'Record Purchase'}</span>
        </button>
      </div>

      {showAddForm && (
        <form onSubmit={(e) => void handleAddPurchase(e)} className="card p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            Log Food Purchase
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label htmlFor="purchase-name" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Product Name *
              </label>
              <input
                id="purchase-name"
                type="text"
                required
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. Organic Oats"
                className="input"
              />
            </div>
            <div>
              <label htmlFor="purchase-brand" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Brand (Optional)
              </label>
              <input
                id="purchase-brand"
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Quaker"
                className="input"
              />
            </div>
            <div>
              <label htmlFor="purchase-category" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Category
              </label>
              <input
                id="purchase-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Grains, Snacks, Produce"
                className="input"
              />
            </div>
            <div>
              <label htmlFor="purchase-member" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Family Member
              </label>
              <select
                id="purchase-member"
                value={familyMemberId}
                onChange={(e) => setFamilyMemberId(e.target.value)}
                className="input"
              >
                <option value="">Shared Household</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="purchase-qty" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Quantity *
              </label>
              <input
                id="purchase-qty"
                type="number"
                step="any"
                min="0.01"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="input font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="purchase-price" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Unit Price ({currency}) *
              </label>
              <input
                id="purchase-price"
                type="number"
                step="any"
                min="0"
                required
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder="0.00"
                className="input font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="purchase-date" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
                Purchase Date
              </label>
              <input
                id="purchase-date"
                type="date"
                value={purchasedAt}
                onChange={(e) => setPurchasedAt(e.target.value)}
                className="input font-mono tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button type="submit" disabled={saving} className="btn-primary w-full py-2.5">
                {saving ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </div>
        </form>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)]">
          {error}
        </div>
      )}

      {/* Search & Filter Toolbar + Table */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-[var(--color-surface-200)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-[var(--color-surface-400)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Filter purchases"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by product, brand, or category..."
                className="input pl-9 pr-3 py-1.5 text-sm"
              />
            </div>

            <select
              aria-label="Filter by family member"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="input py-1.5 px-3 text-xs w-auto"
            >
              <option value="all">All Members</option>
              <option value="household">Shared Household</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="badge font-mono tabular-nums whitespace-nowrap">
            {filtered.length} record(s) · Total {formatCurrency(filteredTotal, currency)}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--color-surface-100)] text-[var(--color-surface-500)] flex items-center justify-center mx-auto">
              <ShoppingBag className="w-6 h-6" strokeWidth={1.6} />
            </div>
            <p className="text-sm font-semibold text-[var(--color-surface-900)]">No matching purchase records</p>
            <p className="text-xs text-[var(--color-surface-500)]">
              Save scanned products from the Food Analysis report or click &ldquo;Record Purchase&rdquo; above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-surface-200)] text-xs font-semibold text-[var(--color-surface-600)]">
                  <th className="py-3 px-5">Product</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-3 text-right">Qty</th>
                  <th className="py-3 px-3 text-right">Unit</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Date</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-surface-100)] text-sm">
                {filtered.map((p) => (
                  <tr key={p.id} className="transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[var(--color-surface-900)]">{p.productName}</p>
                      {(p.brand || p.barcode) && (
                        <p className="text-xs text-[var(--color-surface-500)]">
                          {p.brand || 'No brand'}
                          {p.barcode ? ` · ${p.barcode}` : ''}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="badge text-[11px]">{p.category}</span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--color-surface-700)]">
                      {p.familyMemberName || 'Household'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--color-surface-500)]">
                      {formatSourceLabel(p.source)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-[var(--color-surface-700)]">
                      {p.quantity}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-[var(--color-surface-700)]">
                      {formatCurrency(p.unitPrice, currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-sm font-bold text-[var(--color-surface-900)]">
                      {formatCurrency(p.totalPrice, currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-[var(--color-surface-500)]">
                      {formatDateShort(p.purchasedAt)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setPendingDeletePurchase(p)}
                        aria-label={`Delete purchase ${p.productName}`}
                        className="p-1.5 text-[var(--color-surface-500)] hover:text-[var(--color-danger-700)] hover:bg-[var(--color-danger-50)] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeletePurchase)}
        title="Delete purchase record?"
        description={
          pendingDeletePurchase
            ? `Delete "${pendingDeletePurchase.productName}" (${formatCurrency(pendingDeletePurchase.totalPrice, currency)}) from your purchase ledger?`
            : ''
        }
        loading={deletingPurchase}
        onCancel={() => setPendingDeletePurchase(null)}
        onConfirm={() => {
          if (pendingDeletePurchase) return handleDelete(pendingDeletePurchase.id);
        }}
      />
    </div>
  );
}
