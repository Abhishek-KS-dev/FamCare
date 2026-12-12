/**
 * Household purchase ledger routes (`/purchases`, `/purchases/:id`) for logging and deleting food purchases.
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by `src/services/api.ts`.
 * Depends on `requireAuth`, `server/db/store.ts`, and input sanitizers in `server/utils/sanitize.ts`.
 */
import { Router, type Response } from 'express';
import { db } from '../db/store.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { sanitizeOptionalNumber, sanitizeString } from '../utils/sanitize.ts';

export const purchasesRouter = Router();

/**
 * GET /api/purchases — Protected route (`requireAuth`).
 */
purchasesRouter.get('/purchases', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = typeof req.query.familyId === 'string' ? sanitizeString(req.query.familyId, 40) : undefined;
    const purchases = await db.purchases.listByUser(req.user!.userId, familyId);
    res.json({ purchases });
  } catch (err) {
    console.error('[FamCare] /purchases failed:', err);
    res.status(500).json({ error: 'Failed to load purchase history.' });
  }
});

/**
 * POST /api/purchases — Protected route (`requireAuth`, family ownership checked).
 */
purchasesRouter.post('/purchases', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = sanitizeString(req.body?.familyId, 40);
    const productName = sanitizeString(req.body?.productName, 200);
    const brand = sanitizeString(req.body?.brand, 120) || null;
    const category = sanitizeString(req.body?.category, 120) || 'Uncategorized';
    const barcodeRaw = sanitizeString(req.body?.barcode, 24);
    const barcode = /^[0-9]{4,20}$/.test(barcodeRaw) ? barcodeRaw : null;
    const sourceRaw = req.body?.source;
    const source: 'open_food_facts' | 'ocr_verified' | 'manual_entry' | 'ifct_2017' | 'prepared_dish_db' =
      sourceRaw === 'ocr_verified' || sourceRaw === 'manual_entry' || sourceRaw === 'ifct_2017' || sourceRaw === 'prepared_dish_db' ? sourceRaw : 'open_food_facts';
    const quantity = sanitizeOptionalNumber(req.body?.quantity, 0.01, 10000);
    const unitPrice = sanitizeOptionalNumber(req.body?.unitPrice, 0, 100000);
    const nutriScoreRaw = sanitizeString(req.body?.nutriScore, 2).toUpperCase();
    const nutriScore = ['A', 'B', 'C', 'D', 'E'].includes(nutriScoreRaw) ? nutriScoreRaw : null;

    if (!productName) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }
    if (quantity === null || unitPrice === null) {
      res.status(400).json({ error: 'Valid quantity and unit price are required.' });
      return;
    }

    const ownedFamily = await db.families.findOwnedById(familyId, req.user!.userId);
    if (!ownedFamily) {
      res.status(403).json({ error: 'Invalid or unauthorized family group.' });
      return;
    }

    let familyMemberId: string | null = null;
    let familyMemberName: string | null =
      req.body?.familyMemberName === 'Multiple members' ? 'Multiple members' : null;
    const reqMemberId = sanitizeString(req.body?.familyMemberId, 40);
    if (reqMemberId) {
      const member = await db.familyMembers.findOwnedById(reqMemberId, req.user!.userId);
      if (member) {
        familyMemberId = member.id;
        familyMemberName = member.name;
      }
    }

    let purchasedAt = new Date().toISOString();
    if (typeof req.body?.purchasedAt === 'string' && req.body.purchasedAt.trim()) {
      const d = new Date(req.body.purchasedAt);
      if (!Number.isNaN(d.getTime())) {
        purchasedAt = d.toISOString();
      }
    }

    const totalPrice = Math.round(quantity * unitPrice * 100) / 100;

    const purchase = await db.purchases.create({
      userId: req.user!.userId,
      familyId: ownedFamily.id,
      familyMemberId,
      familyMemberName,
      barcode,
      productName,
      brand,
      category,
      source,
      quantity,
      unitPrice,
      totalPrice,
      nutriScore,
      purchasedAt,
    });

    res.status(201).json({ purchase });
  } catch (err) {
    console.error('[FamCare] /purchases failed:', err);
    res.status(500).json({ error: 'Failed to save purchase record.' });
  }
});

/**
 * DELETE /api/purchases/:id — Protected route (`requireAuth`, ownership checked).
 */
purchasesRouter.delete('/purchases/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const deleted = await db.purchases.deleteOwned(req.params.id, req.user!.userId);
    if (!deleted) {
      res.status(404).json({ error: 'Purchase record not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('[FamCare] /purchases/:id failed:', err);
    res.status(500).json({ error: 'Failed to delete purchase record.' });
  }
});
