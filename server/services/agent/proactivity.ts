/**
 * Proactive household planning and action-confirmation engine for FamCare.
 * Implements `evaluateBudgetWatch`, two-step pending action execution (`confirmPendingAction`,
 * `rejectPendingAction`), and the privacy-safe weekly planner (`runWeeklyPlannerAgent`).
 * Called by `server/routes/agent.routes.ts` and `toolExecutor.ts`; depends on `db`, `deterministicRules.ts`, and `client.ts`.
 */
import crypto from 'crypto';
import { db } from '../../db/store.ts';
import type {
  AgentToolLog,
  BudgetWatchStatus,
  PendingActionRecord,
  ProductData,
  PurchaseRecord,
  ShoppingListItemRecord,
  WeeklyPlanReport,
} from '../../types.ts';
import { checkFamilyCompatibilityDeterministic } from '../deterministicRules.ts';
import { AGENT_MODEL, GEMINI_TURN_TIMEOUT_MS, getGeminiClient, withTimeout } from './client.ts';

/**
 * Evaluates current or target `YYYY-MM` monthly grocery spending against the family's budget limit
 * and calculates a day-of-month linear projection to detect trending overspend early.
 *
 * @param userId - Authenticated owner's user ID.
 * @param familyId - Family group ID.
 * @param requestedMonth - Optional `YYYY-MM` month string (defaults to current calendar month).
 * @returns Structured `BudgetWatchStatus` with warning level (`exceeded` | `projected_over` | `ok` | `no_limit`).
 */
export async function evaluateBudgetWatch(
  userId: string,
  familyId: string,
  requestedMonth?: string
): Promise<BudgetWatchStatus> {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const month = requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : currentMonth;

  const [budgets, purchases, user] = await Promise.all([
    db.budgets.listByUser(userId, familyId),
    db.purchases.listByUser(userId, familyId),
    db.users.findById(userId),
  ]);

  const currentBudget = budgets.find((b) => b.month === month) ?? null;
  const monthPurchases = purchases.filter((p) => p.purchasedAt.slice(0, 7) === month);
  const totalSpent =
    Math.round(monthPurchases.reduce((acc, p) => acc + p.totalPrice, 0) * 100) / 100;
  const budgetLimit = currentBudget?.budgetLimit ?? null;
  const remainingBudget =
    budgetLimit !== null ? Math.round((budgetLimit - totalSpent) * 100) / 100 : null;
  const percentUsed =
    budgetLimit !== null && budgetLimit > 0 ? Math.round((totalSpent / budgetLimit) * 100) : null;
  const currency = currentBudget?.currency || user?.currency || 'USD';

  // Project full-month spend only when inspecting the active current month with recorded spending.
  let projectedSpend: number | null = null;
  if (month === currentMonth && totalSpent > 0) {
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const dayOfMonth = Math.max(1, now.getDate());
    projectedSpend = Math.round(((totalSpent / dayOfMonth) * daysInMonth) * 100) / 100;
  }

  let warningLevel: BudgetWatchStatus['warningLevel'] = 'no_limit';
  let message: string | null = null;

  if (budgetLimit !== null && budgetLimit > 0) {
    if (totalSpent > budgetLimit) {
      warningLevel = 'exceeded';
      message = `Budget exceeded for ${month}: spent ${totalSpent} ${currency} against a ${budgetLimit} ${currency} limit.`;
    } else if ((percentUsed !== null && percentUsed >= 85) || (projectedSpend !== null && projectedSpend > budgetLimit)) {
      warningLevel = 'projected_over';
      message = projectedSpend !== null && projectedSpend > budgetLimit
        ? `Budget watch: spending (${totalSpent} ${currency}) is trending toward ${projectedSpend} ${currency}, above your ${budgetLimit} ${currency} monthly limit.`
        : `Budget watch: ${percentUsed}% of your ${budgetLimit} ${currency} monthly limit is already used.`;
    } else {
      warningLevel = 'ok';
    }
  }

  return {
    month,
    currency,
    budgetLimit,
    totalSpent,
    remainingBudget,
    projectedSpend,
    percentUsed,
    warningLevel,
    message,
  };
}

export type ConfirmActionResult =
  | {
      ok: true;
      action: PendingActionRecord;
      executed: { purchase?: PurchaseRecord; shoppingListItem?: ShoppingListItemRecord };
    }
  | { ok: false; statusCode: 400 | 403 | 404 | 409; error: string };

/**
 * Confirms and executes a previously proposed `PendingActionRecord` (`log_purchase` or
 * `add_to_shopping_list`), validating ownership and preventing duplicate execution.
 *
 * @param actionId - Pending action ID from `db.pendingActions`.
 * @param userId - Authenticated owner's user ID.
 * @returns Confirmation result with updated action and newly persisted purchase/shopping item.
 */
export async function confirmPendingAction(
  actionId: string,
  userId: string
): Promise<ConfirmActionResult> {
  const existing = await db.pendingActions.findOwnedById(actionId, userId);
  if (!existing) {
    return { ok: false, statusCode: 404, error: 'Pending action not found.' };
  }
  if (existing.status !== 'pending') {
    return { ok: false, statusCode: 409, error: `Action has already been ${existing.status}.` };
  }

  const ownedFamily = await db.families.findOwnedById(existing.familyId, userId);
  if (!ownedFamily) {
    return { ok: false, statusCode: 403, error: 'Associated family group is not authorized.' };
  }

  const p = existing.payload;
  const resolved = await db.pendingActions.resolveOwned(actionId, userId, 'confirmed');
  if (!resolved) {
    return { ok: false, statusCode: 409, error: 'Action was already resolved.' };
  }

  if (existing.type === 'log_purchase') {
    const productName = typeof p.productName === 'string' && p.productName.trim() ? p.productName.trim() : 'Food Item';
    const quantity = typeof p.quantity === 'number' && p.quantity > 0 ? p.quantity : 1;
    const unitPrice = typeof p.unitPrice === 'number' && p.unitPrice >= 0 ? p.unitPrice : 0;
    const totalPrice = Math.round(quantity * unitPrice * 100) / 100;

    let familyMemberId: string | null = null;
    let familyMemberName: string | null =
      p.familyMemberName === 'Multiple members' ? 'Multiple members' : null;
    if (typeof p.familyMemberId === 'string' && p.familyMemberId.trim()) {
      const member = await db.familyMembers.findOwnedById(p.familyMemberId.trim(), userId);
      if (member) {
        familyMemberId = member.id;
        familyMemberName = member.name;
      }
    }

    const srcRaw = p.source;
    const source: PurchaseRecord['source'] =
      srcRaw === 'ocr_verified' ||
      srcRaw === 'manual_entry' ||
      srcRaw === 'ifct_2017' ||
      srcRaw === 'prepared_dish_db'
        ? srcRaw
        : 'open_food_facts';

    const purchase = await db.purchases.create({
      userId,
      familyId: ownedFamily.id,
      familyMemberId,
      familyMemberName,
      barcode: typeof p.barcode === 'string' ? p.barcode : null,
      productName,
      brand: typeof p.brand === 'string' ? p.brand : null,
      category: typeof p.category === 'string' && p.category.trim() ? p.category.trim() : 'Uncategorized',
      source,
      quantity,
      unitPrice,
      totalPrice,
      nutriScore: typeof p.nutriScore === 'string' ? p.nutriScore : null,
      purchasedAt: new Date().toISOString(),
    });

    return { ok: true, action: resolved, executed: { purchase } };
  }

  // add_to_shopping_list
  const shoppingListItem = await db.shoppingList.create({
    userId,
    familyId: ownedFamily.id,
    name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Grocery Item',
    category: typeof p.category === 'string' && p.category.trim() ? p.category.trim() : 'Uncategorized',
    quantity: typeof p.quantity === 'string' && p.quantity.trim() ? p.quantity.trim() : '1',
    estimatedPrice: typeof p.estimatedPrice === 'number' && p.estimatedPrice >= 0 ? p.estimatedPrice : null,
    barcode: typeof p.barcode === 'string' ? p.barcode : null,
    notes: typeof p.notes === 'string' ? p.notes : null,
    checked: false,
  });

  return { ok: true, action: resolved, executed: { shoppingListItem } };
}

/**
 * Marks a pending action as rejected so it will never execute.
 *
 * @param actionId - Pending action ID.
 * @param userId - Authenticated owner's user ID.
 * @returns Rejection result or 404/409 error.
 */
export async function rejectPendingAction(
  actionId: string,
  userId: string
): Promise<{ ok: true; action: PendingActionRecord } | { ok: false; statusCode: 404 | 409; error: string }> {
  const existing = await db.pendingActions.findOwnedById(actionId, userId);
  if (!existing) {
    return { ok: false, statusCode: 404, error: 'Pending action not found.' };
  }
  if (existing.status !== 'pending') {
    return { ok: false, statusCode: 409, error: `Action has already been ${existing.status}.` };
  }
  const resolved = await db.pendingActions.resolveOwned(actionId, userId, 'rejected');
  if (!resolved) {
    return { ok: false, statusCode: 409, error: 'Action was already resolved.' };
  }
  return { ok: true, action: resolved };
}

const DEFAULT_SAFE_STAPLES: Array<{ name: string; category: string; quantity: string; estimatedCost: number }> = [
  { name: 'Rolled Oats', category: 'Grains & Rice', quantity: '1 kg', estimatedCost: 4 },
  { name: 'Red Lentils', category: 'Legumes & Pulses', quantity: '1 kg', estimatedCost: 3.5 },
  { name: 'Basmati Rice', category: 'Grains & Rice', quantity: '2 kg', estimatedCost: 6 },
  { name: 'Fresh Spinach', category: 'Vegetables', quantity: '2 bunches', estimatedCost: 3 },
  { name: 'Bananas', category: 'Fruits', quantity: '1 bunch', estimatedCost: 2.5 },
  { name: 'Tomatoes', category: 'Vegetables', quantity: '1 kg', estimatedCost: 2.5 },
];

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Generates a budget-aware, household-safe weekly meal and shopping plan (`POST /agent/plan-week`).
 * Privacy invariant: evaluates member dietary restrictions deterministically on the backend using
 * `checkFamilyCompatibilityDeterministic` and sends ONLY anonymized safe item candidates and budget
 * status to Gemini (never raw member names, allergies, or clinical details).
 * Pending shopping actions require confirmation before writing to `shoppingList`.
 */
export async function runWeeklyPlannerAgent(input: {
  userId: string;
  familyId: string;
}): Promise<WeeklyPlanReport> {
  const executionLogs: AgentToolLog[] = [];
  const tStart = Date.now();

  const [members, purchases, memories, budgetWatch] = await Promise.all([
    db.familyMembers.listByUser(input.userId, input.familyId),
    db.purchases.listByUser(input.userId, input.familyId),
    db.agentMemories.listByFamily(input.userId, input.familyId, { limit: 25 }),
    evaluateBudgetWatch(input.userId, input.familyId),
  ]);

  executionLogs.push({
    step: 1,
    toolName: 'plan_week_context_load',
    reason: 'Load household purchases, budget-watch status, memories, and member rule counts cleanly on backend.',
    inputSummary: { memberCount: members.length, purchaseCount: purchases.length, memoryCount: memories.length },
    outputSummary: { warningLevel: budgetWatch.warningLevel, totalSpent: budgetWatch.totalSpent },
    durationMs: Math.max(1, Date.now() - tStart),
    status: budgetWatch.warningLevel === 'exceeded' ? 'warning' : 'success',
  });

  const rejectedTerms = memories
    .filter((m) => m.kind === 'rejection')
    .map((m) => (m.productRef || m.content).toLowerCase());

  // Deterministically screen past purchases and safe staples against ALL members on backend.
  const toScreenProduct = (name: string, category: string, barcode: string | null): ProductData => ({
    id: `plan-check-${crypto.randomBytes(4).toString('hex')}`,
    barcode,
    name,
    brand: null,
    category,
    categoriesTags: [category.toLowerCase()],
    ingredientsText: name,
    allergensTags: [],
    additivesTags: [],
    nutriScore: null,
    imageUrl: null,
    quantity: '1',
    nutriments: {
      energyKcal: null,
      carbohydrates: null,
      sugars: null,
      protein: null,
      fat: null,
      saturatedFat: null,
      sodium: null,
      salt: null,
      fiber: null,
    },
    source: 'manual_entry',
    missingFields: [],
  });

  let excludedForSafetyCount = 0;
  const safeCandidates: Array<{
    name: string;
    category: string;
    quantity: string;
    estimatedCost: number | null;
    reason: string;
    barcode: string | null;
  }> = [];
  const seenNames = new Set<string>();

  const tryAddCandidate = (
    name: string,
    category: string,
    quantity: string,
    estimatedCost: number | null,
    reason: string,
    barcode: string | null
  ) => {
    const key = name.trim().toLowerCase();
    if (!key || seenNames.has(key)) return;
    if (rejectedTerms.some((term) => term && key.includes(term))) {
      excludedForSafetyCount++;
      return;
    }

    const synthetic = toScreenProduct(name, category, barcode);
    for (const member of members) {
      const compat = checkFamilyCompatibilityDeterministic(synthetic, member);
      if (compat.status === 'CONFLICT') {
        excludedForSafetyCount++;
        return;
      }
    }
    seenNames.add(key);
    safeCandidates.push({ name, category, quantity, estimatedCost, reason, barcode });
  };

  for (const p of purchases.slice(0, 15)) {
    tryAddCandidate(
      p.productName,
      p.category || 'Uncategorized',
      `${p.quantity}`,
      p.unitPrice,
      'Frequently purchased household item with no detected conflicts',
      p.barcode
    );
  }
  for (const staple of DEFAULT_SAFE_STAPLES) {
    if (safeCandidates.length >= 8) break;
    tryAddCandidate(
      staple.name,
      staple.category,
      staple.quantity,
      staple.estimatedCost,
      'Budget-friendly core nutrition staple',
      null
    );
  }

  // Cap shopping suggestions more tightly when budget watch warns of tight/exceeded limit.
  const tightBudget =
    budgetWatch.warningLevel === 'exceeded' || budgetWatch.warningLevel === 'projected_over';
  const shoppingSuggestions = safeCandidates
    .slice(0, tightBudget ? 4 : 6)
    .map(({ name, category, quantity, estimatedCost, reason }) => ({
      name,
      category,
      quantity,
      estimatedCost,
      reason,
    }));

  // Build baseline 7-day meal ideas from safe candidates.
  let meals: Array<{ day: string; suggestions: string[] }> = WEEKDAYS.map((day, idx) => {
    const itemA = shoppingSuggestions[idx % Math.max(1, shoppingSuggestions.length)]?.name || 'Oats & seasonal fruit';
    const itemB =
      shoppingSuggestions[(idx + 2) % Math.max(1, shoppingSuggestions.length)]?.name || 'Lentil & vegetable bowl';
    return {
      day,
      suggestions: [`Breakfast: ${itemA}`, `Dinner: ${itemB} with fresh vegetables`],
    };
  });

  let orchestrationMode: WeeklyPlanReport['orchestrationMode'] = 'deterministic_fallback';
  let modelUsed: string | null = null;
  let geminiUnavailableReason: string | null = null;
  let summary = `Prepared a 7-day meal outline and ${shoppingSuggestions.length} budget-conscious shopping suggestion(s) screened against ${members.length} family profile(s) (${excludedForSafetyCount} past/rejected item(s) excluded).`;
  if (budgetWatch.message) {
    summary += ` ${budgetWatch.message}`;
  }

  const ai = getGeminiClient();
  if (ai) {
    try {
      // Strictly anonymized planner brief (zero member names, ages, or allergy strings sent to Gemini).
      const anonymizedBrief = {
        householdMemberCount: members.length,
        hasActiveDietaryRules: members.some(
          (m) => m.allergies.length + m.dietaryRestrictions.length + m.foodsToAvoid.length > 0
        ),
        budgetWatch,
        safeShoppingCandidates: shoppingSuggestions,
        nonMedicalPreferences: memories
          .filter((m) => m.kind === 'preference' || m.kind === 'note')
          .slice(0, 6)
          .map((m) => m.content),
      };

      const resp = await withTimeout(
        ai.models.generateContent({
          model: AGENT_MODEL,
          contents: `Using ONLY the safe candidate foods and anonymized budget summary below, propose a practical 7-day meal schedule and 2–3 sentence planning summary. Never invent medical claims.\nReturn JSON only: {"meals": [{"day": "Monday", "suggestions": ["...", "..."]}], "summary": "..."}.\n\nContext:\n${JSON.stringify(
            anonymizedBrief,
            null,
            2
          )}`,
          config: { responseMimeType: 'application/json' },
        }),
        GEMINI_TURN_TIMEOUT_MS,
        'Gemini weekly planner'
      );

      const raw = (resp.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      if (raw) {
        const parsed = JSON.parse(raw) as { meals?: unknown; summary?: unknown };
        if (Array.isArray(parsed.meals) && parsed.meals.length > 0) {
          const validMeals = parsed.meals
            .filter(
              (m): m is { day: string; suggestions: string[] } =>
                Boolean(
                  m &&
                    typeof m === 'object' &&
                    typeof (m as { day?: unknown }).day === 'string' &&
                    Array.isArray((m as { suggestions?: unknown }).suggestions)
                )
            )
            .slice(0, 7);
          if (validMeals.length > 0) meals = validMeals;
        }
        if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
          summary = parsed.summary.trim();
        }
        orchestrationMode = 'gemini_agent';
        modelUsed = AGENT_MODEL;
      }
    } catch (err) {
      geminiUnavailableReason =
        err instanceof Error ? err.message : 'Gemini unavailable; used deterministic weekly meal planner.';
    }
  } else {
    geminiUnavailableReason = 'GEMINI_API_KEY is not configured; used deterministic weekly meal planner.';
  }

  // Propose shopping additions as confirmation-gated pending actions (Constraint 3: never write directly).
  const pendingActions: PendingActionRecord[] = [];
  for (const item of shoppingSuggestions.slice(0, 3)) {
    const action = await db.pendingActions.create({
      userId: input.userId,
      familyId: input.familyId,
      type: 'add_to_shopping_list',
      title: `Add ${item.name} (${item.quantity}) to shopping list`,
      description: item.reason,
      payload: {
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        estimatedPrice: item.estimatedCost,
        notes: item.reason,
      },
    });
    pendingActions.push(action);
  }

  executionLogs.push({
    step: executionLogs.length + 1,
    toolName: 'plan_week_propose_actions',
    reason: 'Generate confirmation-gated pending shopping-list actions (no direct DB writes).',
    inputSummary: { proposedCount: pendingActions.length },
    outputSummary: { pendingActionIds: pendingActions.map((a) => a.id) },
    durationMs: 1,
    status: 'success',
  });

  return {
    orchestrationMode,
    modelUsed,
    geminiUnavailableReason,
    familyId: input.familyId,
    budgetWatch,
    excludedForSafetyCount,
    meals,
    shoppingSuggestions,
    pendingActions,
    summary,
    executionLogs,
    timestamp: new Date().toISOString(),
  };
}
