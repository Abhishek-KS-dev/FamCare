/**
 * Ingredients and Allergen Analysis card showing detected allergens, E-number additives,
 * raw ingredient panel text, and parser notes for the analyzed food item.
 * Rendered by `FoodAnalysisSection.tsx`; depends on `AgentAnalysisReport` and `ProductData` types.
 */
import type { AgentAnalysisReport, ProductData } from '../../services/api.ts';

interface IngredientsBreakdownCardProps {
  product: ProductData;
  ingredientAnalysis: AgentAnalysisReport['ingredientAnalysis'];
  familyCompatibility?: AgentAnalysisReport['familyCompatibility'];
}

/**
 * Renders the detected allergens, additives, raw ingredient panel text, and parser notes.
 * When `familyCompatibility` is provided, hides the card unless a compatibility conflict exists.
 *
 * @param props - Analyzed product ingredient text, backend `ingredientAnalysis`, and optional `familyCompatibility`.
 * @returns JSX element for the right-hand ingredients & allergens card, or `null` when no conflict exists.
 */
export function IngredientsBreakdownCard({
  product,
  ingredientAnalysis: ing,
  familyCompatibility,
}: IngredientsBreakdownCardProps) {
  if (familyCompatibility !== undefined && familyCompatibility?.status !== 'CONFLICT') {
    return null;
  }

  return (
    <div className="lg:col-span-5 card p-6 space-y-5">
      <h2 className="font-display text-base font-bold text-[var(--color-surface-900)]">
        Ingredients & Allergen Analysis
      </h2>

      <div className="space-y-3 text-sm">
        <div>
          <p className="text-xs font-semibold text-[var(--color-surface-500)] mb-1.5">
            Declared / Detected Allergens
          </p>
          {ing && ing.detectedAllergens.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {ing.detectedAllergens.map((a) => (
                <span key={a} className="badge badge-danger">
                  {a.charAt(0).toUpperCase() + a.slice(1)}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--color-surface-600)]">
              {ing?.ingredientsAvailable
                ? 'None matched from standard allergen list (verify packaging for trace/may-contain notices).'
                : 'Unavailable — ingredients missing.'}
            </p>
          )}
        </div>

        <div className="pt-3 border-t border-[var(--color-surface-100)]">
          <p className="text-xs font-semibold text-[var(--color-surface-500)] mb-1">Additives (E-Numbers)</p>
          <p className="font-mono text-xs text-[var(--color-surface-900)]">
            {ing && ing.detectedAdditives.length > 0 ? ing.detectedAdditives.join(', ') : 'None listed'}
          </p>
        </div>

        <div className="pt-3 border-t border-[var(--color-surface-100)]">
          <p className="text-xs font-semibold text-[var(--color-surface-500)] mb-1.5">Ingredient Text</p>
          {product.ingredientsText ? (
            <p className="text-xs text-[var(--color-surface-700)] leading-relaxed bg-[var(--color-surface-50)] border border-[var(--color-surface-200)] rounded-xl p-3.5">
              {product.ingredientsText}
            </p>
          ) : (
            <p className="text-xs text-[var(--color-warning-800)] bg-[var(--color-warning-50)] border border-[var(--color-warning-200)] rounded-xl p-3">
              Ingredients list is unavailable for this item.
            </p>
          )}
        </div>

        {ing && ing.notes.length > 0 && (
          <div className="pt-3 border-t border-[var(--color-surface-100)] space-y-1">
            {ing.notes.map((n, i) => (
              <p key={i} className="text-xs text-[var(--color-surface-600)]">
                {n}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
