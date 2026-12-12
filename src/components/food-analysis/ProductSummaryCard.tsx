/**
 * Product identity header card for Food Analysis with source/Nutri-Score badges, Compare/Re-check
 * buttons, and an inline purchase logging drawer backed by `api.createPurchase`.
 * Rendered by `FoodAnalysisSection.tsx`; depends on `src/services/api.ts`, `format.ts`, and `ProductThumbnail`.
 */
import { ExternalLink, Scale, ShoppingBag } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  type AgentAnalysisReport,
  type FamilyMemberRecord,
  type ProductData,
} from '../../services/api.ts';
import { formatCurrency, formatSourceLabel } from '../../utils/format.ts';
import { ProductThumbnail } from '../ProductThumbnail.tsx';

interface ProductSummaryCardProps {
  product: ProductData;
  compat: AgentAnalysisReport['familyCompatibility'];
  activeFamilyId: string;
  members: FamilyMemberRecord[];
  selectedMember: FamilyMemberRecord | null;
  selectedMemberIds?: string[];
  currency: string;
  onAddToComparison: (product: ProductData) => void;
  onPurchaseSaved: () => Promise<void>;
  onReanalyzeForMember: (product: ProductData) => Promise<void>;
}

/**
 * Renders the product summary card and handles inline purchase logging via `api.createPurchase`.
 *
 * @param props - Analyzed product, member/household context, currency, and action callbacks.
 * @returns JSX element for the product header card and inline purchase drawer.
 */
export function ProductSummaryCard({
  product,
  compat,
  activeFamilyId,
  members,
  selectedMember,
  selectedMemberIds,
  currency,
  onAddToComparison,
  onPurchaseSaved,
  onReanalyzeForMember,
}: ProductSummaryCardProps) {
  const effectiveMemberIds =
    selectedMemberIds !== undefined
      ? selectedMemberIds
      : selectedMember
        ? [selectedMember.id]
        : [];
  const defaultPurchaseMemberId = effectiveMemberIds.length === 1 ? effectiveMemberIds[0] : '';

  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [purchaseMemberId, setPurchaseMemberId] = useState<string>(defaultPurchaseMemberId);
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [purchaseNotice, setPurchaseNotice] = useState<string | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [addedToCompare, setAddedToCompare] = useState(false);

  useEffect(() => {
    if (!showPurchaseForm) {
      setPurchaseMemberId(defaultPurchaseMemberId);
    }
  }, [defaultPurchaseMemberId, showPurchaseForm]);

  /**
   * Validates quantity and unit price inputs, saves the analyzed food to the household
   * purchase ledger via `api.createPurchase`, and refreshes workspace data via `onPurchaseSaved`.
   *
   * @param e - Inline purchase form submission event.
   * @returns Promise resolving after the purchase is saved or validation/API errors are shown.
   */
  const handleSavePurchase = async (e: FormEvent) => {
    e.preventDefault();
    setPurchaseError(null);
    setPurchaseNotice(null);

    const qty = Number(quantity);
    const price = Number(unitPrice);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      setPurchaseError('Enter a valid quantity (> 0) and unit price (>= 0).');
      return;
    }

    setSavingPurchase(true);
    try {
      await api.createPurchase({
        familyId: activeFamilyId,
        familyMemberId: purchaseMemberId || null,
        familyMemberName:
          !purchaseMemberId && effectiveMemberIds.length > 1 ? 'Multiple members' : null,
        barcode: product.barcode,
        productName: product.name,
        brand: product.brand,
        category: product.category || 'Uncategorized',
        source: product.source,
        quantity: qty,
        unitPrice: price,
        nutriScore: product.nutriScore,
      });
      await onPurchaseSaved();
      setPurchaseNotice(
        `Saved ${qty} × ${product.name} (${formatCurrency(qty * price, currency)}) to Purchase History.`
      );
      setShowPurchaseForm(false);
      setUnitPrice('');
    } catch (err) {
      setPurchaseError(err instanceof Error ? err.message : 'Unable to save purchase.');
    } finally {
      setSavingPurchase(false);
    }
  };

  return (
    <div className="card p-6">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
        <div className="flex items-start gap-5">
          <ProductThumbnail src={product.imageUrl} alt={product.name} size="lg" />
          <div className="space-y-2">
            <div className="text-xs text-[var(--color-surface-500)] flex flex-wrap items-center gap-2">
              <span className="badge badge-primary">{formatSourceLabel(product.source)}</span>
              {product.barcode && (
                <span className="badge font-mono tabular-nums">Barcode {product.barcode}</span>
              )}
              {product.nutriScore && (
                <span className="badge badge-accent font-bold">Nutri-Score {product.nutriScore}</span>
              )}
            </div>

            <h1 className="font-display text-2xl font-bold text-[var(--color-surface-900)] [text-wrap:balance]">
              {product.name}
            </h1>

            <p className="text-sm text-[var(--color-surface-600)]">
              {product.brand || 'Brand unavailable'}
              {product.category && ` · ${product.category}`}
              {product.quantity && ` · ${product.quantity}`}
            </p>

            {product.offUrl && (
              <a
                href={product.offUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary-700)] hover:underline"
              >
                <span>View record on Open Food Facts</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowPurchaseForm((v) => !v);
              setPurchaseNotice(null);
            }}
            className="btn-primary text-xs py-2 px-4 whitespace-nowrap"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Save as Purchase</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onAddToComparison(product);
              setAddedToCompare(true);
            }}
            className="btn-secondary text-xs py-2 px-4 whitespace-nowrap"
          >
            <Scale className="w-4 h-4 text-[var(--color-surface-600)]" />
            <span>{addedToCompare ? 'Added to Compare' : 'Add to Compare'}</span>
          </button>

          {selectedMember && compat?.memberId !== selectedMember.id && (
            <button
              type="button"
              onClick={() => void onReanalyzeForMember(product)}
              className="btn-secondary text-xs py-2 px-4 whitespace-nowrap"
            >
              <span>Re-check for {selectedMember.name}</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Save Purchase Drawer */}
      {showPurchaseForm && (
        <form
          onSubmit={(e) => void handleSavePurchase(e)}
          className="mt-5 pt-5 border-t border-[var(--color-surface-200)] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label htmlFor="save-purchase-member" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Associated Member
            </label>
            <select
              id="save-purchase-member"
              value={purchaseMemberId}
              onChange={(e) => setPurchaseMemberId(e.target.value)}
              className="input"
            >
              <option value="">
                {effectiveMemberIds.length > 1 ? 'Multiple members (Shared)' : 'Shared Household'}
              </option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="save-purchase-qty" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Quantity
            </label>
            <input
              id="save-purchase-qty"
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
            <label htmlFor="save-purchase-price" className="block text-xs font-semibold text-[var(--color-surface-700)] mb-1">
              Unit Price ({currency})
            </label>
            <input
              id="save-purchase-price"
              type="number"
              step="any"
              min="0"
              required
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              placeholder="e.g. 4.50"
              className="input font-mono tabular-nums"
            />
          </div>
          <button
            type="submit"
            disabled={savingPurchase}
            className="btn-primary py-2.5"
          >
            {savingPurchase ? 'Saving...' : 'Confirm Purchase'}
          </button>
          {purchaseError && (
            <p className="sm:col-span-4 text-xs text-[var(--color-danger-700)]">{purchaseError}</p>
          )}
        </form>
      )}

      {purchaseNotice && (
        <div className="mt-4 p-3 rounded-xl bg-[var(--color-success-50)] border border-[var(--color-success-200)] text-xs text-[var(--color-success-700)]">
          {purchaseNotice}
        </div>
      )}
    </div>
  );
}
