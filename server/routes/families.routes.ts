/**
 * Household family-group routes (`/families`, `/families/:id`) for listing, creating, renaming, and deleting groups.
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by `src/services/api.ts`.
 * Depends on `requireAuth` (`server/middleware/auth.ts`), `server/db/store.ts`, and `server/utils/sanitize.ts`.
 */
import { Router, type Response } from 'express';
import { db } from '../db/store.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { sanitizeString } from '../utils/sanitize.ts';

export const familiesRouter = Router();

/**
 * GET /api/families — Protected route (`requireAuth`).
 */
familiesRouter.get('/families', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    let families = await db.families.listByUser(req.user!.userId);
    if (families.length === 0) {
      const user = await db.users.findById(req.user!.userId);
      const created = await db.families.create(req.user!.userId, `${user?.name || 'My'} Household`);
      families = [created];
    }
    res.json({ families });
  } catch (err) {
    console.error('[FamCare] /families failed:', err);
    res.status(500).json({ error: 'Failed to load family groups.' });
  }
});

/**
 * POST /api/families — Protected route (`requireAuth`).
 */
familiesRouter.post('/families', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const name = sanitizeString(req.body?.name, 100);
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Family group name must be at least 2 characters.' });
      return;
    }
    const family = await db.families.create(req.user!.userId, name);
    res.status(201).json({ family });
  } catch (err) {
    console.error('[FamCare] /families failed:', err);
    res.status(500).json({ error: 'Failed to create family group.' });
  }
});

/**
 * PUT /api/families/:id — Protected route (`requireAuth`, ownership checked).
 */
familiesRouter.put('/families/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const name = sanitizeString(req.body?.name, 100);
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Family group name must be at least 2 characters.' });
      return;
    }
    const updated = await db.families.updateOwned(req.params.id, req.user!.userId, name);
    if (!updated) {
      res.status(404).json({ error: 'Family group not found.' });
      return;
    }
    res.json({ family: updated });
  } catch (err) {
    console.error('[FamCare] /families/:id failed:', err);
    res.status(500).json({ error: 'Failed to update family group.' });
  }
});

/**
 * DELETE /api/families/:id — Protected route (`requireAuth`, ownership checked).
 */
familiesRouter.delete('/families/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const families = await db.families.listByUser(req.user!.userId);
    if (families.length <= 1) {
      res.status(400).json({ error: 'You must keep at least one family group.' });
      return;
    }
    const deleted = await db.families.deleteOwned(req.params.id, req.user!.userId);
    if (!deleted) {
      res.status(404).json({ error: 'Family group not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('[FamCare] /families/:id failed:', err);
    res.status(500).json({ error: 'Failed to delete family group.' });
  }
});
