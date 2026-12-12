/**
 * Family member dietary profile routes (`/family-members`, `/family-members/:id`) with allergy and preference fields.
 * Mounted on `apiRouter` in `server/routes/index.ts` and called by `src/services/api.ts`.
 * Depends on `requireAuth` (`server/middleware/auth.ts`), `server/db/store.ts`, and `server/utils/sanitize.ts`.
 */
import { Router, type Response } from 'express';
import { db } from '../db/store.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { sanitizeOptionalNumber, sanitizeString, sanitizeStringArray } from '../utils/sanitize.ts';

export const familyMembersRouter = Router();

/**
 * GET /api/family-members — Protected route (`requireAuth`).
 */
familyMembersRouter.get('/family-members', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = typeof req.query.familyId === 'string' ? sanitizeString(req.query.familyId, 40) : undefined;
    const members = await db.familyMembers.listByUser(req.user!.userId, familyId);
    res.json({ members });
  } catch (err) {
    console.error('[FamCare] /family-members failed:', err);
    res.status(500).json({ error: 'Failed to load family member profiles.' });
  }
});

/**
 * POST /api/family-members — Protected route (`requireAuth`, family ownership checked).
 */
familyMembersRouter.post('/family-members', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const familyId = sanitizeString(req.body?.familyId, 40);
    const name = sanitizeString(req.body?.name, 80);
    const age = sanitizeOptionalNumber(req.body?.age, 0, 130);
    const allergies = sanitizeStringArray(req.body?.allergies);
    const dietaryRestrictions = sanitizeStringArray(req.body?.dietaryRestrictions);
    const foodsToAvoid = sanitizeStringArray(req.body?.foodsToAvoid);
    const nutritionalPreferences = sanitizeStringArray(req.body?.nutritionalPreferences);

    if (!name || name.length < 1) {
      res.status(400).json({ error: 'Family member name is required.' });
      return;
    }

    const ownedFamily = await db.families.findOwnedById(familyId, req.user!.userId);
    if (!ownedFamily) {
      res.status(403).json({ error: 'Invalid or unauthorized family group.' });
      return;
    }

    const member = await db.familyMembers.create({
      familyId: ownedFamily.id,
      userId: req.user!.userId,
      name,
      age: age !== null ? Math.round(age) : null,
      allergies,
      dietaryRestrictions,
      foodsToAvoid,
      nutritionalPreferences,
    });

    res.status(201).json({ member });
  } catch (err) {
    console.error('[FamCare] /family-members failed:', err);
    res.status(500).json({ error: 'Failed to add family member.' });
  }
});

/**
 * PUT /api/family-members/:id — Protected route (`requireAuth`, ownership checked).
 */
familyMembersRouter.put('/family-members/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const name = sanitizeString(req.body?.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Family member name is required.' });
      return;
    }

    const age = sanitizeOptionalNumber(req.body?.age, 0, 130);
    const updates = {
      name,
      age: age !== null ? Math.round(age) : null,
      allergies: sanitizeStringArray(req.body?.allergies),
      dietaryRestrictions: sanitizeStringArray(req.body?.dietaryRestrictions),
      foodsToAvoid: sanitizeStringArray(req.body?.foodsToAvoid),
      nutritionalPreferences: sanitizeStringArray(req.body?.nutritionalPreferences),
    };

    const updated = await db.familyMembers.updateOwned(req.params.id, req.user!.userId, updates);
    if (!updated) {
      res.status(404).json({ error: 'Family member profile not found.' });
      return;
    }

    res.json({ member: updated });
  } catch (err) {
    console.error('[FamCare] /family-members/:id failed:', err);
    res.status(500).json({ error: 'Failed to update family member profile.' });
  }
});

/**
 * DELETE /api/family-members/:id — Protected route (`requireAuth`, ownership checked).
 */
familyMembersRouter.delete('/family-members/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const deleted = await db.familyMembers.deleteOwned(req.params.id, req.user!.userId);
    if (!deleted) {
      res.status(404).json({ error: 'Family member profile not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('[FamCare] /family-members/:id failed:', err);
    res.status(500).json({ error: 'Failed to delete family member profile.' });
  }
});
