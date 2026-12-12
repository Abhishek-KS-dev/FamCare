/**
 * Authentication middleware and input sanitization helpers used by `server/routes/api.ts`.
 * Handles JWT token creation/verification and protects user-owned API endpoints.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../db/store.ts';

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');
let warnedEphemeralSecret = false;

/**
 * Reads the JWT signing secret from `JWT_SECRET`. Refuses to start/run in production
 * (`NODE_ENV === 'production'` or `VERCEL === '1'`) if `JWT_SECRET` is missing; in
 * development, allows an ephemeral per-process secret with a console warning.
 *
 * @returns Secret string used to sign and verify session tokens.
 */
export function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

  if (configured && configured.length >= 16) {
    return configured;
  }

  if (isProduction) {
    throw new Error(
      configured
        ? 'JWT_SECRET must be at least 16 characters long in production.'
        : 'JWT_SECRET environment variable is required in production.'
    );
  }

  if (!warnedEphemeralSecret) {
    warnedEphemeralSecret = true;
    console.warn(
      '[FamCare] WARNING: JWT_SECRET is not set (or < 16 chars); using an ephemeral dev secret (sessions will reset on server restart).'
    );
  }
  return EPHEMERAL_JWT_SECRET;
}

export interface AuthPayload {
  userId: string;
  email: string;
  tokenVersion?: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

/**
 * Signs a 24-hour JSON Web Token (JWT) containing the user's ID, email, and `tokenVersion`.
 *
 * @param payload - User identity payload (`userId`, `email`, and optional `tokenVersion`) to embed in the token.
 * @returns Signed JWT string for the `Authorization: Bearer` header.
 */
export function signToken(payload: AuthPayload): string {
  return jwt.sign(
    {
      userId: payload.userId,
      email: payload.email,
      tokenVersion: payload.tokenVersion ?? 0,
    },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: '24h' }
  );
}

/**
 * Express middleware that requires a valid Bearer JWT in the `Authorization` header
 * and confirms the token's `tokenVersion` matches the persisted user record (enabling revocation
 * on password change/reset). Attaches `req.user` or responds with HTTP 401.
 *
 * @param req - Express request object extended with optional `user` payload.
 * @param res - Express response object used to return 401 errors when unauthorized.
 * @param next - Callback to pass control to the protected route handler.
 * @returns Promise resolving after authentication succeeds or sends 401.
 */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }

  let decoded: AuthPayload;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as AuthPayload;
    if (!decoded || typeof decoded.userId !== 'string' || typeof decoded.email !== 'string') {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }
  } catch {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  try {
    const user = await db.users.findById(decoded.userId);
    const tokenVer = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
    const userVer = typeof user?.tokenVersion === 'number' ? user.tokenVersion : 0;

    if (!user || tokenVer !== userVer) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    req.user = { userId: user.id, email: user.email, tokenVersion: userVer };
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

export { sanitizeOptionalNumber, sanitizeString, sanitizeStringArray } from '../utils/sanitize.ts';
