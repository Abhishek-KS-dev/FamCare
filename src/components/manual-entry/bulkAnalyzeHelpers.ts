/**
 * Pure payload builders and bulk execution helper for Quick Text multi-item analysis
 * and optional purchase logging. Handles empty member selection ("general nutrition" mode),
 * Malayalam-origin `englishName` / dataset matches, partial failures, and `null` member
 * purchase logging.
 */
import type { AgentAnalysisReport, ProductData, QuickParseItem } from '../../services/api.ts';

export interface BulkItemResult {
  itemId: string;
  displayName: string;
  rawText: string;
  quantityLabel: string;
  ok: boolean;
  report?: AgentAnalysisReport;
  error?: string;
  purchaseLogged?: boolean;
  purchaseError?: string;
}

export interface BulkAnalyzeSummary {
  results: BulkItemResult[];
  succeededCount: number;
  failedCount: number;
  loggedCount: number;
  generalNutritionOnly: boolean;
}

/**
 * Builds the `/api/agent/analyze` request payload for a single Quick Text review row,
 * preferring the matched dataset product and `englishName` (for Malayalam-origin items)
 * while preserving the user's quantity, unit, and `rawText`.
 */
export function buildAnalyzePayloadForReviewItem(
  item: QuickParseItem,
  memberIds: string[]
) {
  const matched = item.match.product;
  const safeMemberIds = Array.isArray(memberIds) ? memberIds : [];
  const quantityStr = `${item.parsed.quantityValue} ${item.parsed.unit}`.trim();
  const displayOrEnglishName =
    item.parsed.englishName?.trim() || item.parsed.name.trim() || matched?.name || 'Food Item';

  const product: Partial<ProductData> & { name: string } = matched
    ? {
        ...matched,
        name: matched.name || displayOrEnglishName,
        quantity: quantityStr || matched.quantity,
      }
    : {
        name: displayOrEnglishName,
        brand: null,
        category: item.parsed.category || 'Other Unpackaged Food',
        quantity: quantityStr || null,
        ingredientsText: displayOrEnglishName,
        source: 'manual_entry',
      };

  return {
    taskType: (matched?.barcode ? 'barcode_analysis' : 'manual_analysis') as
      | 'barcode_analysis'
      | 'manual_analysis',
    familyMemberId: safeMemberIds[0] ?? null,
    memberIds: safeMemberIds,
    requestAlternatives: false,
    rawEntryText: item.rawText || null,
    product,
  };
}

/**
 * Builds the `/api/purchases` payload for a Quick Text review row.
 * Stores `familyMemberId` ONLY when exactly one member is selected; otherwise `null`.
 * Empty or missing unit price defaults to `0`.
 */
export function buildPurchasePayloadForReviewItem(
  item: QuickParseItem,
  familyId: string,
  memberIds: string[],
  rawUnitPrice?: string | number | null
) {
  const safeMemberIds = Array.isArray(memberIds) ? memberIds : [];
  const matched = item.match.product;
  const parsedQty = Number(item.parsed.quantityValue);
  const quantity = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

  const parsedPrice =
    rawUnitPrice === undefined || rawUnitPrice === null || String(rawUnitPrice).trim() === ''
      ? 0
      : Number(rawUnitPrice);
  const unitPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;

  return {
    familyId,
    familyMemberId: safeMemberIds.length === 1 ? safeMemberIds[0] : null,
    familyMemberName: safeMemberIds.length > 1 ? 'Multiple members' : null,
    barcode: matched?.barcode ?? null,
    productName: matched?.name || item.parsed.englishName?.trim() || item.parsed.name.trim() || 'Food Item',
    brand: matched?.brand ?? null,
    category: matched?.category || item.parsed.category || 'Uncategorized',
    source: matched?.source ?? ('manual_entry' as const),
    quantity,
    unitPrice,
    nutriScore: matched?.nutriScore ?? null,
  };
}

/**
 * Runs bulk analysis (and optional purchase logging) across all review items without
 * aborting if an individual item fails.
 */
export async function runBulkAnalyzeAndLog(params: {
  items: QuickParseItem[];
  memberIds: string[];
  logPurchases: boolean;
  familyId?: string;
  pricesById?: Record<string, string>;
  analyzeFn: (payload: ReturnType<typeof buildAnalyzePayloadForReviewItem>) => Promise<{ report: AgentAnalysisReport }>;
  createPurchaseFn?: (payload: ReturnType<typeof buildPurchasePayloadForReviewItem>) => Promise<unknown>;
  onProgress?: (completed: number, total: number, currentName: string) => void;
}): Promise<BulkAnalyzeSummary> {
  const { items, memberIds, logPurchases, familyId, pricesById = {}, analyzeFn, createPurchaseFn, onProgress } = params;
  const safeMemberIds = Array.isArray(memberIds) ? memberIds : [];
  const results: BulkItemResult[] = [];
  let succeededCount = 0;
  let failedCount = 0;
  let loggedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const displayName = item.parsed.name.trim() || item.match.product?.name || `Item ${i + 1}`;
    const quantityLabel = `${item.parsed.quantityValue} ${item.parsed.unit}`.trim();
    onProgress?.(i + 1, items.length, displayName);

    let report: AgentAnalysisReport | undefined;
    let itemError: string | undefined;
    try {
      const payload = buildAnalyzePayloadForReviewItem(item, safeMemberIds);
      const res = await analyzeFn(payload);
      report = res.report;
      succeededCount++;
    } catch (err) {
      failedCount++;
      itemError = err instanceof Error ? err.message : 'Unable to analyze item.';
    }

    let purchaseLogged = false;
    let purchaseError: string | undefined;
    if (logPurchases && createPurchaseFn && familyId) {
      try {
        const purchasePayload = buildPurchasePayloadForReviewItem(
          item,
          familyId,
          safeMemberIds,
          pricesById[item.id]
        );
        await createPurchaseFn(purchasePayload);
        purchaseLogged = true;
        loggedCount++;
      } catch (err) {
        purchaseError = err instanceof Error ? err.message : 'Failed to log purchase.';
      }
    }

    results.push({
      itemId: item.id,
      displayName,
      rawText: item.rawText,
      quantityLabel,
      ok: !itemError,
      report,
      error: itemError,
      purchaseLogged,
      purchaseError,
    });
  }

  return {
    results,
    succeededCount,
    failedCount,
    loggedCount,
    generalNutritionOnly: safeMemberIds.length === 0,
  };
}
