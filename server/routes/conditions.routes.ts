/**
 * Health conditions catalog route (`GET /api/conditions`) exposing the curated
 * `healthConditions.json` entries to authenticated clients as the single source of truth.
 * Mounted on `apiRouter` in `server/routes/index.ts`; uses no external AI services.
 */
import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { getAllHealthConditions, searchHealthConditions } from '../services/conditions.ts';
import { sanitizeString } from '../utils/sanitize.ts';

export const conditionsRouter = Router();

/**
 * GET /api/conditions — Protected route (`requireAuth`).
 * Returns all curated health conditions or filters by `?q=` across English, Malayalam, and Manglish aliases.
 */
conditionsRouter.get('/conditions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? sanitizeString(req.query.q, 80) : '';
    const conditions = q ? searchHealthConditions(q) : getAllHealthConditions();
    res.json({ conditions });
  } catch (err) {
    console.error('[FamCare] GET /conditions failed:', err);
    res.status(500).json({ error: 'Failed to load health conditions catalog.' });
  }
});
