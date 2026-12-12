/**
 * Single-use email verification and password-reset token generation/SHA-256 hashing helpers,
 * plus a dummy bcrypt hash to prevent timing attacks when an email does not exist.
 * Called by `server/routes/auth.routes.ts`; depends on Node `crypto` and `bcryptjs`.
 */
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

/**
 * Computes the SHA-256 hex digest of a raw single-use auth token so plaintext tokens
 * are never stored in the database.
 *
 * @param rawToken - Plain hex token received from an email link or request payload.
 * @returns Lowercase SHA-256 hex digest string.
 */
export function hashAuthToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Generates a cryptographically random 32-byte token along with its SHA-256 database hash
 * and ISO expiration timestamp.
 *
 * @param ttlMs - Token validity duration in milliseconds (24h for verification, 1h for reset).
 * @returns `{ rawToken, tokenHash, expiresIso }`.
 */
export function createSingleUseToken(ttlMs: number): {
  rawToken: string;
  tokenHash: string;
  expiresIso: string;
} {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    tokenHash: hashAuthToken(rawToken),
    expiresIso: new Date(Date.now() + ttlMs).toISOString(),
  };
}

let dummyPasswordHash: string | null = null;

/**
 * Lazily builds a throwaway bcrypt hash (cost 12, same as real users) used only for timing
 * equalisation when login receives an unknown email.
 *
 * @returns Precomputed bcrypt hash string.
 */
export function getDummyPasswordHash(): string {
  if (!dummyPasswordHash) {
    dummyPasswordHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);
  }
  return dummyPasswordHash;
}
