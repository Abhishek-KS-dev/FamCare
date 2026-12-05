/**
 * Authentication middleware and input sanitization helpers used by `server/routes/api.ts`.
 * Handles JWT token creation/verification and protects user-owned API endpoints.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');

/**
 * Reads the JWT signing secret from environment variables, falling back to a random
 * per-server-restart secret if `JWT_SECRET` is missing or shorter than 16 characters.
 *
 * @returns Secret string used to sign and verify session tokens.
 */
function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_JWT_SECRET;
}

export interface AuthPayload {
  userId: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

/**
 * Signs a 24-hour JSON Web Token (JWT) containing the user's ID and email.
 *
 * @param payload - User identity payload (`userId` and `email`) to embed in the token.
 * @returns Signed JWT string for the `Authorization: Bearer` header.
 */
export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, getJwtSecret(), { algorithm: 'HS256', expiresIn: '24h' });
}

/**
 * Express middleware that requires a valid Bearer JWT in the `Authorization` header.
 * Attaches the decoded `user` identity to `req.user` or responds with HTTP 401.
 *
 * @param req - Express request object extended with optional `user` payload.
 * @param res - Express response object used to return 401 errors when unauthorized.
 * @param next - Callback to pass control to the protected route handler.
 * @returns Nothing; either responds with 401 or invokes `next()`.
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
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

  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as AuthPayload;
    if (!decoded || typeof decoded.userId !== 'string' || typeof decoded.email !== 'string') {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }
    req.user = { userId: decoded.userId, email: decoded.email };
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

/**
 * Cleans an untrusted text input by removing invisible control characters, trimming
 * whitespace, and truncating it to a safe maximum length.
 *
 * @param value - Unknown raw input value from query/body parameters.
 * @param maxLen - Maximum allowed string length (defaults to 200).
 * @returns Cleaned string, or empty string if input was not a string.
 */
export function sanitizeString(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  // Remove ASCII control characters and trim whitespace to prevent injection/layout issues
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

/**
 * Cleans an array of strings by sanitizing each element, removing empty items and
 * case-insensitive duplicates, and capping the total list size.
 *
 * @param value - Unknown raw value expected to be an array of strings.
 * @param maxItems - Maximum number of items kept in the returned array (defaults to 40).
 * @param maxLen - Maximum character length per item (defaults to 80).
 * @returns Deduplicated array of clean strings.
 */
export function sanitizeStringArray(value: unknown, maxItems = 40, maxLen = 80): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const s = sanitizeString(item, maxLen);
    if (!s) continue;
    const key = s.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(s);
    }
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

/**
 * Converts an optional numeric input into a bounded number rounded to 3 decimal places,
 * returning `null` if missing, non-numeric, or outside the allowed range.
 *
 * @param value - Unknown input value (number, numeric string, empty, or null).
 * @param min - Minimum valid numeric value (defaults to 0).
 * @param max - Maximum valid numeric value (defaults to 1,000,000).
 * @returns Sanitized number rounded to 3 decimals, or `null` when absent/invalid.
 */
export function sanitizeOptionalNumber(value: unknown, min = 0, max = 1000000): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1000) / 1000;
}
