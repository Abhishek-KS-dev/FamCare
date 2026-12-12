/**
 * Monthly household budget routes (`/budgets/summary`, `/budgets`) aggregating spend totals and 6-month trends.
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by `OverviewSection` and `BudgetManagementSection`.
 * Depends on `requireAuth`, `server/db/store.ts`, and `server/utils/sanitize.ts`.
 */
import { Router, type Response } from 'express';
import { db } from '../db/store.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { sanitizeOptionalNumber, sanitizeString } from '../utils/sanitize.ts';

export const budgetsRouter = Router();

/**
 * GET /api/budgets/summary — Protected route (`requireAuth`, family ownership checked).
 */
budgetsRouter.get('/budgets/summary', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = sanitizeString(req.query.familyId, 40);
    const now = new Date();
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const monthParam = sanitizeString(req.query.month, 10);
    const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;

    const ownedFamily = await db.families.findOwnedById(familyId, req.user!.userId);
    if (!ownedFamily) {
      res.status(403).json({ error: 'Invalid or unauthorized family group.' });
      return;
    }

    const [budgets, purchases, user] = await Promise.all([
      db.budgets.listByUser(req.user!.userId, ownedFamily.id),
      db.purchases.listByUser(req.user!.userId, ownedFamily.id),
      db.users.findById(req.user!.userId),
    ]);

    const currentBudget = budgets.find((b) => b.month === month) ?? null;

    const monthPurchases = purchases.filter((p) => p.purchasedAt.slice(0, 7) === month);
    const totalSpent =
      Math.round(monthPurchases.reduce((acc, p) => acc + p.totalPrice, 0) * 100) / 100;
    const budgetLimit = currentBudget?.budgetLimit ?? null;
    const remainingBudget =
      budgetLimit !== null ? Math.round((budgetLimit - totalSpent) * 100) / 100 : null;

    // Category breakdown for the selected month
    const categoryMap = new Map<string, number>();
    for (const p of monthPurchases) {
      const cat = p.category || 'Uncategorized';
      categoryMap.set(cat, Math.round(((categoryMap.get(cat) ?? 0) + p.totalPrice) * 100) / 100);
    }
    const categoryBreakdown = Array.from(categoryMap.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);

    // 6-month trend ending at selected month
    const [yrStr, moStr] = month.split('-');
    const baseYear = Number(yrStr);
    const baseMonthIdx = Number(moStr) - 1;
    const monthlyTrend: Array<{ month: string; spent: number; budgetLimit: number | null }> = [];

    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(baseYear, baseMonthIdx - offset, 1);
      const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const spent =
        Math.round(
          purchases
            .filter((p) => p.purchasedAt.slice(0, 7) === mKey)
            .reduce((acc, p) => acc + p.totalPrice, 0) * 100
        ) / 100;
      const bRec = budgets.find((b) => b.month === mKey);
      monthlyTrend.push({ month: mKey, spent, budgetLimit: bRec?.budgetLimit ?? null });
    }

    res.json({
      month,
      currency: currentBudget?.currency || user?.currency || 'USD',
      budgetLimit,
      totalSpent,
      remainingBudget,
      purchaseCount: monthPurchases.length,
      categoryBreakdown,
      monthlyTrend,
      budgets,
    });
  } catch (err) {
    console.error('[FamCare] /budgets/summary failed:', err);
    res.status(500).json({ error: 'Failed to calculate monthly budget summary.' });
  }
});

/**
 * POST /api/budgets — Protected route (`requireAuth`, family ownership checked).
 */
budgetsRouter.post('/budgets', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = sanitizeString(req.body?.familyId, 40);
    const month = sanitizeString(req.body?.month, 10);
    const budgetLimit = sanitizeOptionalNumber(req.body?.budgetLimit, 0, 10000000);

    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'Month must use YYYY-MM format.' });
      return;
    }
    if (budgetLimit === null) {
      res.status(400).json({ error: 'Please enter a valid non-negative monthly budget limit.' });
      return;
    }

    const ownedFamily = await db.families.findOwnedById(familyId, req.user!.userId);
    if (!ownedFamily) {
      res.status(403).json({ error: 'Invalid or unauthorized family group.' });
      return;
    }

    const user = await db.users.findById(req.user!.userId);
    const currency = sanitizeString(req.body?.currency, 10).toUpperCase() || user?.currency || 'USD';

    const budget = await db.budgets.upsert({
      userId: req.user!.userId,
      familyId: ownedFamily.id,
      month,
      budgetLimit,
      currency,
    });

    res.json({ budget });
  } catch (err) {
    console.error('[FamCare] /budgets failed:', err);
    res.status(500).json({ error: 'Failed to save monthly budget.' });
  }
});
