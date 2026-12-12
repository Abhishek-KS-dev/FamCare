/**
 * Central Food Intelligence Agent routes (`/agent/analyze`, `/agent/alternatives`, `/agent/compare`).
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by scanners, manual entry, and comparison views.
 * Depends on `requireAuth`, `server/services/foodIntelligenceAgent.ts`, `deterministicRules.ts`, `openFoodFacts.ts`, and `db`.
 */
import { Router, type Response } from 'express';
import { db } from '../db/store.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { findAndEvaluateAlternatives } from '../services/alternativeSearch.ts';
import {
  confirmPendingAction,
  rejectPendingAction,
  runFoodComparisonAgent,
  runFoodIntelligenceAgent,
  runWeeklyPlannerAgent,
} from '../services/foodIntelligenceAgent.ts';
import type { AgentChatMessage, FamilyMemberRecord, ProductData } from '../types.ts';
import { buildProductFromClientPayload } from '../utils/productPayload.ts';
import { sanitizeString } from '../utils/sanitize.ts';

export const agentRouter = Router();

export const MAX_SCREENING_MEMBERS = 10;

export type AuthorizedMembersResolution =
  | { ok: true; members: FamilyMemberRecord[]; familyId: string | null }
  | { ok: false; statusCode: 400 | 403; error: string };

/**
 * Resolves and authorizes one or more selected family members (`memberIds[]` and/or legacy
 * `familyMemberId` / `memberId`) and their owning `familyId` for the authenticated user.
 * Rejects non-array `memberIds`, >10 members, unknown IDs, or members from another user/family.
 *
 * @param rawBody - Untrusted request body object.
 * @param userId - Authenticated user ID.
 * @returns Authorized `{ members, familyId }` or an HTTP error descriptor.
 */
export async function resolveAuthorizedMembers(
  rawBody: unknown,
  userId: string
): Promise<AuthorizedMembersResolution> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;

  let explicitFamilyId: string | null = null;
  const requestedFamilyId = sanitizeString(body.familyId, 40);
  if (requestedFamilyId) {
    const ownedFamily = await db.families.findOwnedById(requestedFamilyId, userId);
    if (!ownedFamily) {
      return { ok: false, statusCode: 403, error: 'Selected family group is not authorized for this account.' };
    }
    explicitFamilyId = ownedFamily.id;
  }

  const rawIds: string[] = [];
  if (body.memberIds !== undefined && body.memberIds !== null) {
    if (!Array.isArray(body.memberIds)) {
      return { ok: false, statusCode: 400, error: 'memberIds must be an array of family member IDs.' };
    }
    if (body.memberIds.length > MAX_SCREENING_MEMBERS) {
      return {
        ok: false,
        statusCode: 400,
        error: `You can screen at most ${MAX_SCREENING_MEMBERS} family members at once.`,
      };
    }
    for (const entry of body.memberIds) {
      if (typeof entry !== 'string') {
        return { ok: false, statusCode: 400, error: 'Each entry in memberIds must be a valid ID string.' };
      }
      const clean = sanitizeString(entry, 40);
      if (!clean) {
        return { ok: false, statusCode: 400, error: 'memberIds cannot contain empty IDs.' };
      }
      if (!rawIds.includes(clean)) rawIds.push(clean);
    }
  }

  // Backward compatibility: include legacy single `familyMemberId` or `memberId` if supplied.
  const legacyId = sanitizeString(body.familyMemberId ?? body.memberId, 40);
  if (legacyId && !rawIds.includes(legacyId)) {
    rawIds.push(legacyId);
  }

  if (rawIds.length > MAX_SCREENING_MEMBERS) {
    return {
      ok: false,
      statusCode: 400,
      error: `You can screen at most ${MAX_SCREENING_MEMBERS} family members at once.`,
    };
  }

  const members: FamilyMemberRecord[] = [];
  let targetFamilyId = explicitFamilyId;

  for (const memberId of rawIds) {
    const member = await db.familyMembers.findOwnedById(memberId, userId);
    if (!member) {
      return {
        ok: false,
        statusCode: 403,
        error: 'One or more selected family members are unknown or not authorized for this account.',
      };
    }
    if (!targetFamilyId) {
      targetFamilyId = member.familyId;
    } else if (member.familyId !== targetFamilyId) {
      return {
        ok: false,
        statusCode: 403,
        error: 'All selected family members must belong to the same family group.',
      };
    }
    members.push(member);
  }

  if (!targetFamilyId) {
    const userFamilies = await db.families.listByUser(userId);
    targetFamilyId = userFamilies[0]?.id ?? null;
  }

  return { ok: true, members, familyId: targetFamilyId };
}

/**
 * Resolves and authorizes the active `familyId` from the selected member, request body,
 * or the authenticated user's first household group.
 */
async function resolveAuthorizedFamilyId(
  rawFamilyId: unknown,
  familyMember: FamilyMemberRecord | null,
  userId: string,
  res: Response
): Promise<{ ok: true; familyId: string | null } | { ok: false }> {
  if (familyMember?.familyId) {
    return { ok: true, familyId: familyMember.familyId };
  }
  const requestedFamilyId = sanitizeString(rawFamilyId, 40);
  if (requestedFamilyId) {
    const ownedFamily = await db.families.findOwnedById(requestedFamilyId, userId);
    if (!ownedFamily) {
      res.status(403).json({ error: 'Selected family group is not authorized for this account.' });
      return { ok: false };
    }
    return { ok: true, familyId: ownedFamily.id };
  }
  const userFamilies = await db.families.listByUser(userId);
  return { ok: true, familyId: userFamilies[0]?.id ?? null };
}

/**
 * Verifies that an optional `familyMemberId` belongs to the authenticated user.
 * Returns `{ ok: true, member }` on success, or sends a `403` error and returns `{ ok: false }`.
 */
async function resolveAuthorizedMember(
  rawMemberId: unknown,
  userId: string,
  res: Response,
  errorMessage: string
): Promise<{ ok: true; member: FamilyMemberRecord | null } | { ok: false }> {
  const familyMemberId = sanitizeString(rawMemberId, 40);
  if (!familyMemberId) {
    return { ok: true, member: null };
  }
  const member = await db.familyMembers.findOwnedById(familyMemberId, userId);
  if (!member) {
    res.status(403).json({ error: errorMessage });
    return { ok: false };
  }
  return { ok: true, member };
}

/**
 * POST /api/agent/analyze — Protected route (`requireAuth`).
 */
agentRouter.post('/agent/analyze', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const taskType = req.body?.taskType;
    if (taskType !== 'barcode_analysis' && taskType !== 'ocr_analysis' && taskType !== 'manual_analysis') {
      res.status(400).json({ error: 'Invalid analysis taskType.' });
      return;
    }

    const memberCheck = await resolveAuthorizedMembers(req.body, req.user!.userId);
    if (memberCheck.ok === false) {
      res.status(memberCheck.statusCode).json({ error: memberCheck.error });
      return;
    }
    const familyMember = memberCheck.members[0] ?? null;
    const familyMembers = memberCheck.members;
    const familyId = memberCheck.familyId;
    const requestAlternatives = Boolean(req.body?.requestAlternatives);

    const rawLabel = req.body?.labelImage;
    const labelImage =
      rawLabel &&
      typeof rawLabel === 'object' &&
      typeof rawLabel.imageBase64 === 'string' &&
      typeof rawLabel.mimeType === 'string'
        ? { imageBase64: rawLabel.imageBase64, mimeType: rawLabel.mimeType }
        : null;

    if (taskType === 'barcode_analysis') {
      const barcode = sanitizeString(req.body?.barcode, 24);
      if (!/^[0-9]{4,20}$/.test(barcode)) {
        res.status(400).json({ error: 'Please provide a valid numeric barcode (4 to 20 digits).' });
        return;
      }

      const report = await runFoodIntelligenceAgent({
        taskType: 'barcode_analysis',
        barcode,
        familyMember,
        familyMembers,
        userId: req.user!.userId,
        familyId,
        requestAlternatives,
        labelImage,
      });
      res.json({ report });
      return;
    }

    if (taskType === 'ocr_analysis') {
      if (!req.body?.product || typeof req.body.product !== 'object') {
        res.status(400).json({ error: 'OCR product payload is required.' });
        return;
      }
      if (!req.body.product.verifiedByUser) {
        res.status(400).json({
          error: 'Please review and confirm verification of OCR-extracted text before running analysis.',
        });
        return;
      }
      const product = buildProductFromClientPayload(req.body.product, 'ocr_verified');
      if (!product) {
        res.status(400).json({ error: 'Product name is required for OCR analysis.' });
        return;
      }

      const report = await runFoodIntelligenceAgent({
        taskType: 'ocr_analysis',
        providedProduct: product,
        familyMember,
        familyMembers,
        userId: req.user!.userId,
        familyId,
        requestAlternatives,
        labelImage,
      });
      res.json({ report });
      return;
    }

    // manual_analysis
    const rawEntryText = sanitizeString(req.body?.rawEntryText, 500) || null;
    if (!req.body?.product || typeof req.body.product !== 'object') {
      res.status(400).json({ error: 'Manual food entry payload is required.' });
      return;
    }
    const product = buildProductFromClientPayload(req.body.product, 'manual_entry');
    if (!product) {
      res.status(400).json({ error: 'Food name is required for manual analysis.' });
      return;
    }

    const report = await runFoodIntelligenceAgent({
      taskType: 'manual_analysis',
      providedProduct: product,
      familyMember,
      familyMembers,
      userId: req.user!.userId,
      familyId,
      requestAlternatives,
      rawEntryText,
      labelImage,
    });
    res.json({ report });
  } catch (err) {
    console.error('Agent analyze error:', err);
    res.status(500).json({ error: 'Food Intelligence Agent encountered an error while analyzing the product.' });
  }
});

/**
 * POST /api/agent/chat — Protected route (`requireAuth`).
 * Handles conversational follow-ups with short-term conversation history and long-term `AgentMemory`.
 */
agentRouter.post('/agent/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const chatMessage = sanitizeString(req.body?.message, 1000);
    if (!chatMessage) {
      res.status(400).json({ error: 'Please enter a follow-up question or message.' });
      return;
    }

    const memberCheck = await resolveAuthorizedMembers(req.body, req.user!.userId);
    if (memberCheck.ok === false) {
      res.status(memberCheck.statusCode).json({ error: memberCheck.error });
      return;
    }
    const familyMember = memberCheck.members[0] ?? null;
    const familyMembers = memberCheck.members;
    const familyId = memberCheck.familyId;

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history: AgentChatMessage[] = rawHistory
      .filter((m: unknown): m is { role?: unknown; content?: unknown } => Boolean(m && typeof m === 'object'))
      .slice(-12)
      .map((m: { role?: unknown; content?: unknown }): AgentChatMessage => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: sanitizeString(m.content, 1500),
      }))
      .filter((m: AgentChatMessage) => m.content.length > 0);

    let providedProduct: ProductData | null = null;
    if (req.body?.product && typeof req.body.product === 'object') {
      const rawSource = req.body.product.source;
      const source: ProductData['source'] =
        rawSource === 'ocr_verified' ||
        rawSource === 'manual_entry' ||
        rawSource === 'ifct_2017' ||
        rawSource === 'prepared_dish_db'
          ? rawSource
          : 'open_food_facts';
      providedProduct = buildProductFromClientPayload(req.body.product, source);
    }

    const rawLabel = req.body?.labelImage;
    const labelImage =
      rawLabel &&
      typeof rawLabel === 'object' &&
      typeof rawLabel.imageBase64 === 'string' &&
      typeof rawLabel.mimeType === 'string'
        ? { imageBase64: rawLabel.imageBase64, mimeType: rawLabel.mimeType }
        : null;

    const report = await runFoodIntelligenceAgent({
      taskType: 'chat',
      chatMessage,
      history,
      providedProduct,
      familyMember,
      familyMembers,
      userId: req.user!.userId,
      familyId,
      requestAlternatives: Boolean(req.body?.requestAlternatives),
      labelImage,
    });
    res.json({ report });
  } catch (err) {
    console.error('Agent chat error:', err);
    res.status(500).json({ error: 'Food Intelligence Agent could not answer the follow-up right now.' });
  }
});

/**
 * POST /api/agent/alternatives — Protected route (`requireAuth`).
 */
agentRouter.post('/agent/alternatives', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.body?.product || typeof req.body.product !== 'object') {
      res.status(400).json({ error: 'Base product data is required to find alternatives.' });
      return;
    }

    const rawSource = req.body.product.source;
    const source: 'open_food_facts' | 'ocr_verified' | 'manual_entry' | 'ifct_2017' | 'prepared_dish_db' =
      rawSource === 'ocr_verified' || rawSource === 'manual_entry' || rawSource === 'ifct_2017' || rawSource === 'prepared_dish_db' ? rawSource : 'open_food_facts';

    const product = buildProductFromClientPayload(req.body.product, source);
    if (!product) {
      res.status(400).json({ error: 'Valid product name is required.' });
      return;
    }

    const memberCheck = await resolveAuthorizedMembers(req.body, req.user!.userId);
    if (memberCheck.ok === false) {
      res.status(memberCheck.statusCode).json({ error: memberCheck.error });
      return;
    }

    const customQuery = sanitizeString(req.body?.query, 80);
    const relaxHealthComparison = Boolean(req.body?.relaxHealthComparison);
    const ignoreProfileFilters = Boolean(req.body?.ignoreProfileFilters);
    const { alternatives, error } = await findAndEvaluateAlternatives(
      product,
      memberCheck.members,
      {
        customQuery,
        relaxHealthComparison,
        ignoreProfileFilters,
        pageSize: 24,
      }
    );

    res.json({ alternatives, error });
  } catch (err) {
    console.error('Error fetching alternatives:', err);
    const msg = err instanceof Error ? err.message : 'Unable to retrieve alternative recommendations.';
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /api/agent/compare — Protected route (`requireAuth`).
 */
agentRouter.post('/agent/compare', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawProducts = req.body?.products;
    if (!Array.isArray(rawProducts) || rawProducts.length < 2 || rawProducts.length > 4) {
      res.status(400).json({ error: 'Please provide between 2 and 4 products to compare.' });
      return;
    }

    const products: ProductData[] = [];
    for (const item of rawProducts) {
      if (!item || typeof item !== 'object') continue;
      const src =
        item.source === 'ocr_verified' || item.source === 'manual_entry' ? item.source : 'open_food_facts';
      const parsed = buildProductFromClientPayload(item as Record<string, unknown>, src);
      if (parsed) products.push(parsed);
    }

    if (products.length < 2) {
      res.status(400).json({ error: 'At least 2 valid products are required for comparison.' });
      return;
    }

    const memberCheck = await resolveAuthorizedMembers(req.body, req.user!.userId);
    if (memberCheck.ok === false) {
      res.status(memberCheck.statusCode).json({ error: memberCheck.error });
      return;
    }
    const familyMembers = memberCheck.members;
    const familyId = memberCheck.familyId;

    const comparison = await runFoodComparisonAgent(products, familyMembers, {
      userId: req.user!.userId,
      familyId,
    });
    res.json({ comparison });
  } catch (err) {
    console.error('Compare error:', err);
    res.status(500).json({ error: 'Failed to compare selected products.' });
  }
});

/**
 * POST /api/agent/actions/:id/confirm — Protected route (`requireAuth`, owner check inside confirmPendingAction).
 */
agentRouter.post('/agent/actions/:id/confirm', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = sanitizeString(req.params.id, 40);
    const result = await confirmPendingAction(id, req.user!.userId);
    if (result.ok === false) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.json({ action: result.action, executed: result.executed });
  } catch (err) {
    console.error('Confirm action error:', err);
    res.status(500).json({ error: 'Failed to confirm pending agent action.' });
  }
});

/**
 * POST /api/agent/actions/:id/reject — Protected route (`requireAuth`, owner check inside rejectPendingAction).
 */
agentRouter.post('/agent/actions/:id/reject', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = sanitizeString(req.params.id, 40);
    const result = await rejectPendingAction(id, req.user!.userId);
    if (result.ok === false) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.json({ action: result.action });
  } catch (err) {
    console.error('Reject action error:', err);
    res.status(500).json({ error: 'Failed to reject pending agent action.' });
  }
});

/**
 * POST /api/agent/plan-week — Protected route (`requireAuth`, owned family checked).
 */
agentRouter.post('/agent/plan-week', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyCheck = await resolveAuthorizedFamilyId(
      req.body?.familyId,
      null,
      req.user!.userId,
      res
    );
    if (!familyCheck.ok) return;
    if (!familyCheck.familyId) {
      res.status(400).json({ error: 'No family group found for this account.' });
      return;
    }

    const weeklyPlan = await runWeeklyPlannerAgent({
      userId: req.user!.userId,
      familyId: familyCheck.familyId,
    });
    res.json({ plan: weeklyPlan });
  } catch (err) {
    console.error('Plan week error:', err);
    res.status(500).json({ error: 'Unable to generate weekly household plan right now.' });
  }
});

/**
 * GET /api/agent/shopping-list — Protected route (`requireAuth`).
 */
agentRouter.get('/agent/shopping-list', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = typeof req.query.familyId === 'string' ? sanitizeString(req.query.familyId, 40) : undefined;
    const items = await db.shoppingList.listByUser(req.user!.userId, familyId || undefined);
    res.json({ items });
  } catch (err) {
    console.error('Shopping list load error:', err);
    res.status(500).json({ error: 'Failed to load shopping list.' });
  }
});
