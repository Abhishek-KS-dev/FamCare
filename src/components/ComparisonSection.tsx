/**
 * Side-by-side Product Comparison screen. Lets users search Open Food Facts products
 * or barcodes, queue 2–4 products with optional prices, and run `api.compareProducts`
 * to view a comparison matrix and grouped Chart.js macronutrient bar chart.
 */
import {
  AlertTriangle,
  Loader2,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  api,
  type AgentComparisonReport,
  type FamilyMemberRecord,
  type ProductData,
} from '../services/api.ts';
import { formatCurrency } from '../utils/format.ts';
import { HeaderMemberSelector } from './HeaderMemberSelector.tsx';
import { ExecutionTraceCard } from './food-analysis/ExecutionTraceCard.tsx';
import { ProductThumbnail } from './ProductThumbnail.tsx';

interface ComparisonSectionProps {
  products: ProductData[];
  members: FamilyMemberRecord[];
  selectedMemberId: string | null;
  selectedMemberIds?: string[];
  currency: string;
  onAddProduct: (product: ProductData) => void;
  onRemoveProduct: (id: string) => void;
  onUpdateProductPrice: (id: string, price: number | null) => void;
  onSelectMember: (id: string | null) => void;
  onChangeSelectedMemberIds?: (ids: string[]) => void;
}

/**
 * Multi-product comparison workspace allowing 2–4 products to be searched (`api.lookupBarcode`
 * or `api.searchProducts`), priced, and compared via `api.compareProducts` against a chosen
 * family member's dietary profile. Syncs queued products and selected member with `App.tsx`.
 *
 * @param props - Queued `products`, household `members`, `selectedMemberId`, `currency`, and callbacks.
 * @returns JSX element for the Product Comparison screen.
 */
export function ComparisonSection({
  products,
  members,
  selectedMemberId,
  selectedMemberIds,
  currency,
  onAddProduct,
  onRemoveProduct,
  onUpdateProductPrice,
  onSelectMember,
  onChangeSelectedMemberIds,
}: ComparisonSectionProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ProductData[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<AgentComparisonReport | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  const effectiveMemberIds =
    selectedMemberIds !== undefined
      ? selectedMemberIds
      : selectedMemberId
        ? [selectedMemberId]
        : [];
  const handleMemberIdsChange =
    onChangeSelectedMemberIds ?? ((ids: string[]) => onSelectMember(ids[0] ?? null));

  /**
   * Searches Open Food Facts by numeric barcode (`api.lookupBarcode`) or text keywords
   * (`api.searchProducts`) and populates `searchResults` for adding to the tray.
   *
   * @param e - Search form submission event.
   * @returns Promise resolving after search results or error text are updated.
   */
  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (q.length < 2) return;
    setSearchError(null);
    setSearching(true);
    try {
      if (/^[0-9]{4,20}$/.test(q)) {
        const res = await api.lookupBarcode(q);
        if (res.found && res.product) {
          setSearchResults([res.product]);
        } else {
          setSearchResults([]);
          setSearchError(res.error || 'Barcode not found in Open Food Facts.');
        }
      } else {
        const res = await api.searchProducts(q);
        setSearchResults(res.products);
        if (res.products.length === 0) {
          setSearchError(res.error || 'No products found in Open Food Facts for that query.');
        }
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Open Food Facts search failed.');
    } finally {
      setSearching(false);
    }
  };

  /**
   * Sends the 2–4 queued products and selected family member ID to `api.compareProducts`
   * to generate the comparison matrix, key differences, and agent summary.
   *
   * @returns Promise resolving when `comparison` state is populated or an error is set.
   */
  const handleRunComparison = async () => {
    if (products.length < 2) {
      setCompareError('Add at least 2 products to compare.');
      return;
    }
    setCompareError(null);
    setComparing(true);
    try {
      const { comparison: result } = await api.compareProducts({
        products,
        familyMemberId: effectiveMemberIds[0] ?? null,
        memberIds: effectiveMemberIds,
      });
      setComparison(result);
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setComparing(false);
    }
  };

  const chartColors = ['#0f766e', '#059669', '#d97706', '#475569'];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-700)] mb-1">
          Multi-Product Evaluation · Open Food Facts & Agent Comparison
        </p>
        <h1 className="section-title">Product Comparison</h1>
        <p className="mt-1 text-sm text-[var(--color-surface-600)] max-w-2xl">
          Select 2 to 4 products to compare ingredients, allergens, per-100g nutrition, optional store prices, and compatibility for a chosen family member.
        </p>
      </div>

      {/* Add Products via Live Open Food Facts Search */}
      <div className="card p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
            1. Add Products to Compare ({products.length}/4)
          </h2>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[var(--color-surface-500)] font-medium whitespace-nowrap">
              Screening:
            </span>
            <HeaderMemberSelector
              members={members}
              selectedMemberIds={effectiveMemberIds}
              onChangeSelectedIds={handleMemberIdsChange}
            />
          </div>
        </div>

        {effectiveMemberIds.length === 0 && (
          <div className="p-3 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] text-xs text-[var(--color-surface-600)] flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--color-surface-400)] shrink-0" />
            <span>
              Select at least one member to screen compatibility across products (nutrition-only comparison still works).
            </span>
          </div>
        )}

        <form onSubmit={(e) => void handleSearch(e)} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            aria-label="Search Open Food Facts products"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search Open Food Facts by product name or barcode (e.g. chocolate biscuits, oat milk)"
            className="input flex-1"
          />
          <button
            type="submit"
            disabled={searching || products.length >= 4}
            className="btn-secondary whitespace-nowrap"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Search Open Food Facts</span>
          </button>
        </form>

        {searchError && (
          <p className="text-xs text-[var(--color-danger-700)] font-medium">{searchError}</p>
        )}

        {searchResults.length > 0 && (
          <div className="divide-y divide-[var(--color-surface-100)] border border-[var(--color-surface-200)] rounded-xl max-h-64 overflow-y-auto">
            {searchResults.map((item) => {
              const alreadyAdded = products.some(
                (p) => (p.barcode && item.barcode && p.barcode === item.barcode) || p.id === item.id
              );
              return (
                <div
                  key={item.id}
                  className="p-3 flex items-center justify-between gap-3 hover:bg-[var(--color-surface-50)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductThumbnail src={item.imageUrl} alt={item.name} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--color-surface-900)] truncate">{item.name}</p>
                      <p className="text-xs text-[var(--color-surface-500)] truncate">
                        {item.brand || 'Brand unavailable'}
                        {item.nutriScore ? ` · Nutri-Score ${item.nutriScore}` : ''}
                        {item.barcode ? ` · ${item.barcode}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={alreadyAdded || products.length >= 4}
                    onClick={() => onAddProduct(item)}
                    className="btn-primary text-xs py-1.5 px-3 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{alreadyAdded ? 'Added' : 'Add'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Selected Comparison Tray */}
        {products.length > 0 && (
          <div className="pt-4 border-t border-[var(--color-surface-200)] space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {products.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--color-surface-900)] truncate">{p.name}</p>
                      <p className="text-xs text-[var(--color-surface-500)] truncate">{p.brand || 'No brand listed'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveProduct(p.id)}
                      aria-label={`Remove ${p.name}`}
                      className="p-1 text-[var(--color-surface-400)] hover:text-[var(--color-danger-700)] rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--color-surface-600)] mb-1">
                      Optional Price ({currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={p.userPrice ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        onUpdateProductPrice(p.id, v === '' ? null : Number(v));
                      }}
                      placeholder="Not entered"
                      className="input py-1 px-2.5 font-mono tabular-nums text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-[var(--color-surface-500)]">
                {products.length < 2
                  ? 'Add at least 1 more product to run the comparison agent.'
                  : 'Ready to run side-by-side analysis.'}
              </p>
              <button
                type="button"
                disabled={products.length < 2 || comparing}
                onClick={() => void handleRunComparison()}
                className="btn-primary whitespace-nowrap"
              >
                {comparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Scale className="w-4 h-4" />}
                <span>{comparing ? 'Comparing...' : 'Run Agent Comparison'}</span>
              </button>
            </div>
          </div>
        )}

        {compareError && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--color-danger-50)] border border-[var(--color-danger-200)] text-xs text-[var(--color-danger-700)]">
            {compareError}
          </div>
        )}
      </div>

      {/* Comparison Results */}
      {comparison && (
        <div className="space-y-6">
          <div className="card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
                Comparison Summary & Key Differences
              </h2>
              <span className="badge">
                {comparison.memberNames && comparison.memberNames.length > 1
                  ? `Screened for ${comparison.memberNames.length} members (${comparison.memberNames.join(', ')})`
                  : comparison.memberName
                    ? `Screened for ${comparison.memberName}`
                    : 'No family profile selected'}
              </span>
            </div>

            {comparison.winnerIndex !== null &&
              comparison.winnerIndex !== undefined &&
              comparison.items[comparison.winnerIndex] && (
                <div className="p-3.5 rounded-xl bg-[var(--color-primary-50)] border border-[var(--color-primary-200)] flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--color-primary-100)] text-[var(--color-primary-700)] flex items-center justify-center shrink-0">
                    <Trophy className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--color-primary-900)]">
                      Overall Winner: {comparison.items[comparison.winnerIndex].product.name}
                    </p>
                    {comparison.winnerReason && (
                      <p className="text-[11px] text-[var(--color-primary-800)] mt-0.5">
                        {comparison.winnerReason}
                      </p>
                    )}
                  </div>
                </div>
              )}

            <p className="text-sm text-[var(--color-surface-700)] leading-relaxed">{comparison.agentSummary}</p>

            {comparison.keyDifferences.length > 0 && (
              <div className="pt-3 border-t border-[var(--color-surface-100)]">
                <p className="text-xs font-bold text-[var(--color-surface-900)] mb-2">Highlighted Differences</p>
                <ul className="list-disc pl-5 text-xs text-[var(--color-surface-600)] space-y-1">
                  {comparison.keyDifferences.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--color-surface-200)]">
                    <th className="py-3.5 px-5 text-xs font-semibold text-[var(--color-surface-600)] w-44">Attribute</th>
                    {comparison.items.map((it) => (
                      <th key={it.product.id} className="py-3.5 px-4 min-w-[200px]">
                        <div className="flex items-center gap-3">
                          <ProductThumbnail src={it.product.imageUrl} alt={it.product.name} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[var(--color-surface-900)] truncate">{it.product.name}</p>
                            <p className="text-xs font-normal text-[var(--color-surface-500)] truncate">
                              {it.product.brand || 'Brand unavailable'}
                            </p>
                          </div>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-surface-100)] text-xs">
                  {(() => {
                    const matrixMembers = comparison.items[0]?.memberCompatibility ?? [];
                    if (matrixMembers.length > 0) {
                      return matrixMembers.map((memberCol, memberIdx) => (
                        <tr key={memberCol.memberId}>
                          <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)]">
                            Compatibility ({memberCol.memberName})
                          </td>
                          {comparison.items.map((it) => {
                            const c =
                              it.memberCompatibility?.find((mc) => mc.memberId === memberCol.memberId) ??
                              it.memberCompatibility?.[memberIdx] ??
                              null;
                            return (
                              <td key={it.product.id} className="py-3 px-4">
                                {c?.status === 'CONFLICT' ? (
                                  <span
                                    className="badge badge-danger"
                                    title={c.conflicts.map((x) => x.ruleTriggered).join(', ')}
                                  >
                                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                    <span>{c.conflicts.length} Conflict(s)</span>
                                  </span>
                                ) : c?.status === 'CAUTION_INCOMPLETE_DATA' ? (
                                  <span className="badge badge-warning">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>Missing Ingredients</span>
                                  </span>
                                ) : (
                                  <span className="badge badge-success">
                                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                    <span>No Known Conflicts</span>
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ));
                    }
                    if (comparison.memberName) {
                      return (
                        <tr>
                          <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)]">
                            Compatibility ({comparison.memberName})
                          </td>
                          {comparison.items.map((it) => {
                            const c = it.familyCompatibility;
                            return (
                              <td key={it.product.id} className="py-3 px-4">
                                {c?.status === 'CONFLICT' ? (
                                  <span className="badge badge-danger">
                                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                    <span>{c.conflicts.length} Conflict(s)</span>
                                  </span>
                                ) : c?.status === 'CAUTION_INCOMPLETE_DATA' ? (
                                  <span className="badge badge-warning">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>Missing Ingredients</span>
                                  </span>
                                ) : (
                                  <span className="badge badge-success">
                                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                    <span>No Known Conflicts</span>
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    }
                    return null;
                  })()}
                  <tr>
                    <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)]">Nutri-Score</td>
                    {comparison.items.map((it) => (
                      <td key={it.product.id} className="py-3 px-4 font-mono font-bold text-[var(--color-surface-900)]">
                        {it.product.nutriScore ? (
                          <span className="badge badge-accent">{it.product.nutriScore}</span>
                        ) : (
                          'Unavailable'
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)]">Price (Entered)</td>
                    {comparison.items.map((it) => (
                      <td key={it.product.id} className="py-3 px-4 font-mono tabular-nums text-[var(--color-surface-900)]">
                        {it.product.userPrice !== null && it.product.userPrice !== undefined
                          ? formatCurrency(it.product.userPrice, currency)
                          : 'Not entered'}
                      </td>
                    ))}
                  </tr>
                  {[
                    { label: 'Calories (kcal / 100g)', fn: (p: ProductData) => p.nutriments.energyKcal, unit: ' kcal' },
                    { label: 'Sugar (g / 100g)', fn: (p: ProductData) => p.nutriments.sugars, unit: ' g' },
                    { label: 'Protein (g / 100g)', fn: (p: ProductData) => p.nutriments.protein, unit: ' g' },
                    { label: 'Total Fat (g / 100g)', fn: (p: ProductData) => p.nutriments.fat, unit: ' g' },
                    { label: 'Saturated Fat (g / 100g)', fn: (p: ProductData) => p.nutriments.saturatedFat, unit: ' g' },
                    { label: 'Sodium (g / 100g)', fn: (p: ProductData) => p.nutriments.sodium, unit: ' g' },
                  ].map((row) => (
                    <tr key={row.label}>
                      <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)]">{row.label}</td>
                      {comparison.items.map((it) => {
                        const val = row.fn(it.product);
                        return (
                          <td key={it.product.id} className="py-3 px-4 font-mono tabular-nums text-[var(--color-surface-800)]">
                            {val !== null ? `${val}${row.unit}` : 'Unavailable'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)]">Detected Allergens</td>
                    {comparison.items.map((it) => (
                      <td key={it.product.id} className="py-3 px-4 text-[var(--color-surface-600)]">
                        {it.ingredientAnalysis.detectedAllergens.length > 0
                          ? it.ingredientAnalysis.detectedAllergens.join(', ')
                          : it.ingredientAnalysis.ingredientsAvailable
                            ? 'None matched'
                            : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-semibold text-[var(--color-surface-900)] align-top">Ingredients</td>
                    {comparison.items.map((it) => (
                      <td key={it.product.id} className="py-3 px-4 text-[var(--color-surface-600)] align-top leading-relaxed">
                        {it.product.ingredientsText
                          ? it.product.ingredientsText.slice(0, 180) +
                            (it.product.ingredientsText.length > 180 ? '…' : '')
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="card p-6">
            <h3 className="font-display text-base font-bold text-[var(--color-surface-900)] mb-4">
              Nutritional Comparison Chart (g per 100g)
            </h3>
            <div className="h-64">
              <Bar
                data={{
                  labels: ['Sugars (g)', 'Protein (g)', 'Total Fat (g)', 'Sat. Fat (g)', 'Fiber (g)'],
                  datasets: comparison.items.map((it, idx) => ({
                    label: it.product.name.slice(0, 28),
                    data: [
                      it.product.nutriments.sugars ?? 0,
                      it.product.nutriments.protein ?? 0,
                      it.product.nutriments.fat ?? 0,
                      it.product.nutriments.saturatedFat ?? 0,
                      it.product.nutriments.fiber ?? 0,
                    ],
                    backgroundColor: chartColors[idx % chartColors.length],
                    borderRadius: 6,
                  })),
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { position: 'bottom' } },
                  scales: {
                    y: { beginAtZero: true, grid: { color: '#edf3ef' } },
                    x: { grid: { display: false } },
                  },
                }}
              />
            </div>
          </div>

          <ExecutionTraceCard report={comparison} />
        </div>
      )}
    </div>
  );
}
