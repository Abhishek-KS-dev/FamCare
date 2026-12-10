/**
 * Express API router mounted at `/api`. Defines authentication, family/member CRUD,
 * Open Food Facts & IFCT product lookups, Gemini Vision OCR label extraction,
 * Food Intelligence Agent analysis/alternatives/comparison, purchase ledger, and budget routes.
 */
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import { db, getStorageStatus } from '../db/store.ts';
import {
  requireAuth,
  sanitizeOptionalNumber,
  sanitizeString,
  sanitizeStringArray,
  signToken,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import {
  deriveAlternativeSearchTerms,
  evaluateAlternativeCandidates,
} from '../services/deterministicRules.ts';
import {
  resolveAppUrl,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../services/email.ts';
import {
  getGeminiClient,
  runFoodComparisonAgent,
  runFoodIntelligenceAgent,
  withTimeout,
} from '../services/foodIntelligenceAgent.ts';
import {
  fetchProductByBarcode,
  searchOpenFoodFactsProducts,
} from '../services/openFoodFacts.ts';
import { searchIFCT, type IFCTSearchResult } from '../services/ifct.ts';
import type { ProductData, ProductNutriments } from '../types.ts';

export const apiRouter = Router();

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const AUTH_RATE_LIMIT_MAX = 5;
const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

// In-memory sliding window timestamps keyed by `${scope}:ip:${ip}` and `${scope}:email:${email}`.
const authRateLimitBuckets = new Map<string, number[]>();

/**
 * Computes the SHA-256 hex digest of a raw single-use auth token so plaintext tokens
 * are never stored in the database.
 *
 * @param rawToken - Plain hex token received from an email link or request payload.
 * @returns Lowercase SHA-256 hex digest string.
 */
function hashAuthToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Generates a cryptographically random 32-byte token along with its SHA-256 database hash
 * and ISO expiration timestamp.
 *
 * @param ttlMs - Token validity duration in milliseconds (24h for verification, 1h for reset).
 * @returns `{ rawToken, tokenHash, expiresIso }`.
 */
function createSingleUseToken(ttlMs: number): {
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

/** Lazily builds a throwaway bcrypt hash (cost 12, same as real users) used only for timing equalisation. */
function getDummyPasswordHash(): string {
  if (!dummyPasswordHash) {
    dummyPasswordHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);
  }
  return dummyPasswordHash;
}

/**
 * Extracts the client IP address from forwarded headers or socket metadata for rate limiting.
 *
 * @param req - Incoming Express request.
 * @returns Best-effort client IP string.
 */
function getClientIp(req: Request): string {
  // `req.ip` honours Express's `trust proxy` setting (enabled only for Vercel in api/index.ts),
  // so a client can no longer dodge rate limits by spoofing an X-Forwarded-For header.
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/**
 * Inspects one sliding-window rate-limit bucket without recording a new timestamp,
 * pruning expired entries and returning whether it is still below `AUTH_RATE_LIMIT_MAX`.
 *
 * @param key - Bucket identifier (`<route>:ip:<ip>` or `<route>:email:<email>`).
 * @param now - Current epoch timestamp in milliseconds.
 * @returns `{ allowed: true }` or `{ allowed: false, retryAfterSeconds }`.
 */
function peekRateLimitBucket(
  key: string,
  now: number
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const cutoff = now - AUTH_RATE_LIMIT_WINDOW_MS;
  const recent = (authRateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);

  // Periodically prune stale map entries so long-running processes do not leak memory.
  if (authRateLimitBuckets.size > 5000) {
    for (const [bucketKey, timestamps] of authRateLimitBuckets.entries()) {
      const alive = timestamps.filter((ts) => ts > cutoff);
      if (alive.length === 0) {
        authRateLimitBuckets.delete(bucketKey);
      } else {
        authRateLimitBuckets.set(bucketKey, alive);
      }
    }
  }

  if (recent.length >= AUTH_RATE_LIMIT_MAX) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + AUTH_RATE_LIMIT_WINDOW_MS - now) / 1000));
    authRateLimitBuckets.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }

  if (recent.length > 0) {
    authRateLimitBuckets.set(key, recent);
  } else {
    authRateLimitBuckets.delete(key);
  }
  return { allowed: true };
}

/**
 * Builds the list of IP and optional email rate-limit bucket keys for an auth endpoint scope.
 *
 * @param scope - Endpoint scope identifier (`login`, `forgot-password`, `resend-verification`).
 * @param req - Incoming Express request.
 * @param email - Optional normalized target email address.
 * @returns Array of bucket keys (`${scope}:ip:...` and optional `${scope}:email:...`).
 */
function getAuthRateLimitKeys(scope: string, req: Request, email?: string): string[] {
  const ip = getClientIp(req);
  const keys = [`${scope}:ip:${ip}`];
  if (email) {
    keys.push(`${scope}:email:${email}`);
  }
  return keys;
}

/**
 * Records the current timestamp into every rate-limit bucket for `scope` after checks pass
 * (or after a failed attempt when tracking failures separately, such as `login`).
 *
 * @param scope - Endpoint scope identifier (`login`, `forgot-password`, `resend-verification`).
 * @param req - Incoming Express request.
 * @param email - Optional normalized target email address.
 * @param now - Optional epoch timestamp in milliseconds (defaults to `Date.now()`).
 * @returns Nothing.
 */
function recordAuthRateLimitHit(scope: string, req: Request, email?: string, now = Date.now()): void {
  const cutoff = now - AUTH_RATE_LIMIT_WINDOW_MS;
  for (const key of getAuthRateLimitKeys(scope, req, email)) {
    const recent = (authRateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
    recent.push(now);
    authRateLimitBuckets.set(key, recent);
  }
}

/**
 * Clears the email-specific rate-limit bucket for a scope (used after a successful login
 * so valid authentication resets prior failed-attempt pressure on that email).
 *
 * @param scope - Endpoint scope identifier (e.g. `'login'`).
 * @param email - Normalized target email address.
 * @returns Nothing.
 */
function clearAuthRateLimitEmail(scope: string, email?: string): void {
  if (!email) return;
  authRateLimitBuckets.delete(`${scope}:email:${email}`);
}

/**
 * Enforces two-phase per-IP and per-email in-memory rate limits (5 requests per 15 minutes):
 * Phase 1 checks that every key is below `AUTH_RATE_LIMIT_MAX` without mutating any bucket;
 * Phase 2 records the hit only if every key passes (and `options.record !== false`).
 * Sends HTTP `429` with `Retry-After` if any bucket is full.
 *
 * @param scope - Endpoint scope identifier (`login`, `forgot-password`, `resend-verification`).
 * @param req - Incoming Express request.
 * @param res - Express response used when returning HTTP 429.
 * @param email - Optional normalized target email address.
 * @param options - Optional `{ record?: boolean }`; pass `{ record: false }` to check without recording immediately.
 * @returns `true` if allowed to proceed, or `false` if blocked with a 429 response.
 */
function checkAuthRateLimit(
  scope: string,
  req: Request,
  res: Response,
  email?: string,
  options?: { record?: boolean }
): boolean {
  const now = Date.now();
  const keys = getAuthRateLimitKeys(scope, req, email);

  // Phase 1: check every bucket first without recording so a block never charges any bucket.
  let blockingRetryAfter = 0;
  for (const key of keys) {
    const result = peekRateLimitBucket(key, now);
    if (result.allowed === false && result.retryAfterSeconds > blockingRetryAfter) {
      blockingRetryAfter = result.retryAfterSeconds;
    }
  }

  if (blockingRetryAfter > 0) {
    res.setHeader('Retry-After', String(blockingRetryAfter));
    res.status(429).json({
      error: 'Too many attempts. Please wait a few minutes and try again.',
    });
    return false;
  }

  // Phase 2: record timestamp across all buckets only when allowed and immediate recording is enabled.
  if (options?.record !== false) {
    recordAuthRateLimitHit(scope, req, email, now);
  }
  return true;
}

/**
 * Shared handler for `GET` and `POST /api/auth/verify-email`.
 * Validates the raw verification token against its stored SHA-256 hash and 24-hour expiry,
 * marks the account verified, and clears the single-use token.
 *
 * @param rawToken - Plain hex token supplied via query string or JSON body.
 * @param res - Express response returning success or 400 error JSON.
 * @returns Promise resolving after the response is sent.
 */
async function handleVerifyEmailToken(rawToken: string, res: Response): Promise<void> {
  const token = rawToken.trim();
  if (!token) {
    res.status(400).json({ error: 'Verification token is required.' });
    return;
  }

  const user = await db.users.findByVerificationTokenHash(hashAuthToken(token));
  if (!user) {
    res.status(400).json({ error: 'Verification link is invalid or has already been used.' });
    return;
  }

  const expiresMs = user.verificationExpires ? new Date(user.verificationExpires).getTime() : 0;
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    await db.users.update(user.id, { verificationTokenHash: null, verificationExpires: null });
    res.status(400).json({ error: 'Verification link has expired. Please request a new verification email.' });
    return;
  }

  await db.users.update(user.id, {
    emailVerified: true,
    verificationTokenHash: null,
    verificationExpires: null,
  });

  res.json({ ok: true, message: 'Email verified successfully. You can now sign in.' });
}

/**
 * Sanitizes a client-submitted product object (from OCR verification, manual entry, or comparison)
 * into a server-validated `ProductData` record, deriving salt/sodium equivalents and listing missing fields.
 *
 * @param body - Raw JSON object sent from the frontend.
 * @param source - Verified data origin tag (`ocr_verified`, `manual_entry`, `open_food_facts`, etc.).
 * @returns Normalized `ProductData`, or `null` if the required product name is empty.
 */
function buildProductFromClientPayload(
  body: Record<string, unknown>,
  source: 'ocr_verified' | 'manual_entry' | 'open_food_facts' | 'ifct_2017' | 'prepared_dish_db'
): ProductData | null {
  const name = sanitizeString(body.name, 160);
  if (!name) return null;

  const rawNutriments =
    body.nutriments && typeof body.nutriments === 'object'
      ? (body.nutriments as Record<string, unknown>)
      : {};

  const nutriments: ProductNutriments = {
    energyKcal: sanitizeOptionalNumber(rawNutriments.energyKcal, 0, 10000),
    carbohydrates: sanitizeOptionalNumber(rawNutriments.carbohydrates, 0, 1000),
    sugars: sanitizeOptionalNumber(rawNutriments.sugars, 0, 1000),
    protein: sanitizeOptionalNumber(rawNutriments.protein, 0, 1000),
    fat: sanitizeOptionalNumber(rawNutriments.fat, 0, 1000),
    saturatedFat: sanitizeOptionalNumber(rawNutriments.saturatedFat, 0, 1000),
    sodium: sanitizeOptionalNumber(rawNutriments.sodium, 0, 1000),
    salt: sanitizeOptionalNumber(rawNutriments.salt, 0, 1000),
    fiber: sanitizeOptionalNumber(rawNutriments.fiber, 0, 1000),
  };

  // Derive missing sodium or salt using standard 2.5x ratio (salt = sodium * 2.5)
  if (nutriments.sodium === null && nutriments.salt !== null) {
    nutriments.sodium = Math.round((nutriments.salt / 2.5) * 1000) / 1000;
  } else if (nutriments.salt === null && nutriments.sodium !== null) {
    nutriments.salt = Math.round(nutriments.sodium * 2.5 * 1000) / 1000;
  }

  const brand = sanitizeString(body.brand, 120) || null;
  const category = sanitizeString(body.category, 120) || null;
  const ingredientsText = sanitizeString(body.ingredientsText, 4000) || null;
  const barcodeRaw = sanitizeString(body.barcode, 24);
  const barcode = /^[0-9]{4,20}$/.test(barcodeRaw) ? barcodeRaw : null;
  const allergensTags = sanitizeStringArray(body.allergensTags, 25, 50).map((a) => a.toLowerCase());
  const additivesTags = sanitizeStringArray(body.additivesTags, 30, 20).map((a) => a.toUpperCase());
  const nutriScoreRaw = sanitizeString(body.nutriScore, 2).toUpperCase();
  const nutriScore = ['A', 'B', 'C', 'D', 'E'].includes(nutriScoreRaw) ? nutriScoreRaw : null;
  const userPrice = sanitizeOptionalNumber(body.userPrice, 0, 100000);

  let imageUrl: string | null = null;
  if (typeof body.imageUrl === 'string' && body.imageUrl.trim()) {
    try {
      const u = new URL(body.imageUrl.trim());
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        imageUrl = u.toString();
      }
    } catch {
      imageUrl = null;
    }
  }

  const missingFields: string[] = [];
  if (!brand && source !== 'manual_entry') missingFields.push('Brand');
  if (!ingredientsText) missingFields.push('Ingredients List');
  if (nutriments.energyKcal === null) missingFields.push('Energy (kcal)');
  if (nutriments.sugars === null) missingFields.push('Sugars');
  if (nutriments.protein === null) missingFields.push('Protein');
  if (nutriments.fat === null) missingFields.push('Total Fat');
  if (nutriments.saturatedFat === null) missingFields.push('Saturated Fat');
  if (nutriments.carbohydrates === null) missingFields.push('Carbohydrates');
  if (nutriments.sodium === null) missingFields.push('Sodium');
  if (nutriments.fiber === null) missingFields.push('Fiber');

  return {
    id: sanitizeString(body.id, 60) || `${source}-${Date.now()}`,
    barcode,
    name,
    brand,
    category,
    categoriesTags: category ? [category.toLowerCase()] : [],
    ingredientsText,
    allergensTags,
    additivesTags,
    nutriScore,
    imageUrl,
    quantity: sanitizeString(body.quantity, 40) || null,
    nutriments,
    source,
    verifiedByUser: source === 'ocr_verified' ? Boolean(body.verifiedByUser) : undefined,
    userPrice,
    missingFields,
    offUrl: source === 'open_food_facts' && barcode ? `https://world.openfoodfacts.org/product/${barcode}` : null,
  };
}

// ==========================================
// System Health (Non-sensitive)
// ==========================================
/**
 * GET /api/health — Public health check (no auth required).
 * Receives nothing and responds with server status, database mode, Gemini availability,
 * and external food API identifier (`{ ok, storageMode, storageNotice, geminiConfigured, externalFoodApi }`).
 *
 * @param _req - Express request object (unused).
 * @param res - Express response object returning JSON health status.
 * @returns Nothing; sends JSON response.
 */
apiRouter.get('/health', (_req, res: Response) => {
  const storage = getStorageStatus();
  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '' && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    storageMode: storage.mode,
    storageNotice: storage.notice,
    geminiConfigured,
    externalFoodApi: 'Open Food Facts (world.openfoodfacts.org)',
  });
});

// ==========================================
// Authentication & User Profile
// ==========================================
/**
 * POST /api/auth/register — Public route (no auth required).
 * Receives `{ name, email, password, familyName?, currency? }`, hashes the password with bcrypt,
 * creates an unverified user + default family group + 24-hour verification token, sends the
 * verification email, and responds with HTTP 201 `{ requiresVerification: true, email, message }`.
 *
 * @param req - Express request carrying registration fields in `req.body`.
 * @param res - Express response prompting email verification, or 400/409/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/auth/register', async (req, res: Response) => {
  try {
    const name = sanitizeString(req.body?.name, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const familyName = sanitizeString(req.body?.familyName, 100) || `${name}'s Household`;
    const currency = sanitizeString(req.body?.currency, 10).toUpperCase() || 'USD';

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = await db.users.findByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const { rawToken, tokenHash, expiresIso } = createSingleUseToken(VERIFICATION_TOKEN_TTL_MS);
    const user = await db.users.create({
      name,
      email,
      passwordHash,
      currency,
      emailVerified: false,
      verificationTokenHash: tokenHash,
      verificationExpires: expiresIso,
    });
    await db.families.create(user.id, familyName);

    const verifyLink = `${resolveAppUrl()}/?verify=${encodeURIComponent(rawToken)}`;
    try {
      await sendVerificationEmail(user.email, verifyLink);
    } catch (mailErr) {
      console.error('Send verification email error:', mailErr);
    }

    res.status(201).json({
      requiresVerification: true,
      email: user.email,
      message: 'Account created! Check your email to verify your account before signing in.',
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Unable to complete registration. Please try again.' });
  }
});

/**
 * GET /api/auth/verify-email — Public route (no auth required).
 * Reads `token` from the query string (`?token=...`), validates the SHA-256 hash and 24-hour
 * expiry, marks the user's email as verified, and clears the single-use verification token.
 *
 * @param req - Express request carrying `?token=...`.
 * @param res - Express response returning verification confirmation or HTTP 400 error.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/auth/verify-email', async (req, res: Response) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    await handleVerifyEmailToken(token, res);
  } catch (err) {
    console.error('Verify email (GET) error:', err);
    res.status(500).json({ error: 'Unable to verify email address.' });
  }
});

/**
 * POST /api/auth/verify-email — Public route (no auth required).
 * Reads `{ token }` from `req.body`, validates the SHA-256 hash and 24-hour expiry, marks the
 * user's email as verified, and clears the single-use verification token.
 *
 * @param req - Express request carrying `{ token }` in `req.body`.
 * @param res - Express response returning verification confirmation or HTTP 400 error.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/auth/verify-email', async (req, res: Response) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    await handleVerifyEmailToken(token, res);
  } catch (err) {
    console.error('Verify email (POST) error:', err);
    res.status(500).json({ error: 'Unable to verify email address.' });
  }
});

/**
 * POST /api/auth/resend-verification — Public route, rate-limited (5 req / 15 min per IP & email).
 * Receives `{ email }`, issues a fresh 24-hour verification token if an unverified account exists,
 * sends the verification email, and always returns a generic success message to avoid enumeration.
 *
 * @param req - Express request carrying `{ email }` in `req.body`.
 * @param res - Express response returning a generic success message or HTTP 400/429.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/auth/resend-verification', async (req, res: Response) => {
  try {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    if (!checkAuthRateLimit('resend-verification', req, res, email)) return;

    const user = await db.users.findByEmail(email);
    if (user && !user.emailVerified) {
      const { rawToken, tokenHash, expiresIso } = createSingleUseToken(VERIFICATION_TOKEN_TTL_MS);
      await db.users.update(user.id, {
        verificationTokenHash: tokenHash,
        verificationExpires: expiresIso,
      });
      const verifyLink = `${resolveAppUrl()}/?verify=${encodeURIComponent(rawToken)}`;
      try {
        await sendVerificationEmail(user.email, verifyLink);
      } catch (mailErr) {
        console.error('Resend verification email error:', mailErr);
      }
    }

    res.json({
      ok: true,
      message: 'If an unverified account exists for that email, a verification link has been sent.',
    });
  } catch (err) {
    console.error('Resend verification error:', err);
    res.status(500).json({ error: 'Unable to process verification request.' });
  }
});

/**
 * POST /api/auth/forgot-password — Public route, rate-limited (5 req / 15 min per IP & email).
 * Receives `{ email }`, generates a single-use 1-hour password reset token if the user exists,
 * sends the reset email, and always responds with a generic confirmation message.
 *
 * @param req - Express request carrying `{ email }` in `req.body`.
 * @param res - Express response returning generic confirmation or HTTP 400/429.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/auth/forgot-password', async (req, res: Response) => {
  try {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    if (!checkAuthRateLimit('forgot-password', req, res, email)) return;

    const user = await db.users.findByEmail(email);
    if (user) {
      const { rawToken, tokenHash, expiresIso } = createSingleUseToken(RESET_TOKEN_TTL_MS);
      await db.users.update(user.id, {
        resetTokenHash: tokenHash,
        resetExpires: expiresIso,
      });
      const resetLink = `${resolveAppUrl()}/?reset=${encodeURIComponent(rawToken)}`;
      try {
        await sendPasswordResetEmail(user.email, resetLink);
      } catch (mailErr) {
        console.error('Password reset email error:', mailErr);
      }
    }

    res.json({
      ok: true,
      message: 'If that email exists, a reset link has been sent.',
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

/**
 * POST /api/auth/reset-password — Public route (no auth required).
 * Receives `{ token, newPassword }`, validates the SHA-256 token hash, 1-hour expiry, and
 * 8-character password minimum, updates the bcrypt hash (cost 12), and clears the reset token.
 *
 * @param req - Express request carrying `{ token, newPassword }` in `req.body`.
 * @param res - Express response confirming reset or returning HTTP 400/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/auth/reset-password', async (req, res: Response) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!token) {
      res.status(400).json({ error: 'Password reset token is required.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const user = await db.users.findByResetTokenHash(hashAuthToken(token));
    if (!user) {
      res.status(400).json({ error: 'Password reset link is invalid or has already been used.' });
      return;
    }

    const expiresMs = user.resetExpires ? new Date(user.resetExpires).getTime() : 0;
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      await db.users.update(user.id, { resetTokenHash: null, resetExpires: null });
      res.status(400).json({ error: 'Password reset link has expired. Please request a new one.' });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.users.update(user.id, {
      passwordHash,
      resetTokenHash: null,
      resetExpires: null,
      tokenVersion: (user.tokenVersion ?? 0) + 1,
    });

    res.json({ ok: true, message: 'Your password has been reset. You can now sign in.' });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Unable to reset password. Please try again.' });
  }
});

/**
 * POST /api/auth/login — Public route, rate-limited (5 req / 15 min per IP & email).
 * Receives `{ email, password }`, verifies the bcrypt password hash, rejects unverified accounts
 * with HTTP 403 (`code: 'EMAIL_NOT_VERIFIED'`), and responds with `{ token, user }` on success.
 *
 * @param req - Express request carrying email and password in `req.body`.
 * @param res - Express response returning session JWT and safe user fields.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/auth/login', async (req, res: Response) => {
  try {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    if (!checkAuthRateLimit('login', req, res, email, { record: false })) return;

    const user = await db.users.findByEmail(email);
    if (!user) {
      // Burn the same bcrypt time as a real check so response timing cannot reveal which emails exist.
      await bcrypt.compare(password, getDummyPasswordHash());
      recordAuthRateLimitHit('login', req, email);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      recordAuthRateLimitHit('login', req, email);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    // Valid credentials: reset the email bucket so successful logins never accumulate failure strikes.
    clearAuthRateLimitEmail('login', email);

    if (!user.emailVerified) {
      res.status(403).json({
        error: 'Please verify your email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }

    const token = signToken({ userId: user.id, email: user.email, tokenVersion: user.tokenVersion });
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, currency: user.currency },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Unable to sign in. Please try again.' });
  }
});

/**
 * GET /api/auth/me — Protected route (`requireAuth`, valid Bearer JWT required).
 * Receives no body and responds with `{ user }` containing the signed-in user's profile fields.
 *
 * @param req - Authenticated Express request with `req.user.userId`.
 * @param res - Express response returning `{ user }` or HTTP 404/500.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await db.users.findById(req.user!.userId);
    if (!user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        currency: user.currency,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    console.error('[FamCare] /auth/me failed:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

/**
 * PUT /api/auth/profile — Protected route (`requireAuth`).
 * Receives `{ name?, currency? }` (currency restricted to USD/EUR/GBP/INR/CAD/AUD)
 * and responds with updated `{ user }`.
 *
 * @param req - Authenticated request with profile updates in `req.body`.
 * @param res - Express response returning updated user data or 404/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.put('/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const name = sanitizeString(req.body?.name, 100);
    const currency = sanitizeString(req.body?.currency, 10).toUpperCase();
    const allowedCurrencies = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'];

    const updates: { name?: string; currency?: string } = {};
    if (name && name.length >= 2) updates.name = name;
    if (currency && allowedCurrencies.includes(currency)) updates.currency = currency;

    const updated = await db.users.update(req.user!.userId, updates);
    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({
      user: { id: updated.id, name: updated.name, email: updated.email, currency: updated.currency },
    });
  } catch (err) {
    console.error('[FamCare] /auth/profile failed:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

/**
 * PUT /api/auth/password — Protected route (`requireAuth`).
 * Receives `{ currentPassword, newPassword }` (min 8 chars), checks current password hash,
 * stores the new bcrypt hash, and responds with `{ ok: true, message }`.
 *
 * @param req - Authenticated request with current and new passwords in `req.body`.
 * @param res - Express response confirming update or returning 400/401/404 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.put('/auth/password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const user = await db.users.findById(req.user!.userId);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const match = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!match) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.users.update(user.id, {
      passwordHash,
      tokenVersion: (user.tokenVersion ?? 0) + 1,
    });
    res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err) {
    console.error('[FamCare] /auth/password failed:', err);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

// ==========================================
// Family Groups (Protected & Owned)
// ==========================================
/**
 * GET /api/families — Protected route (`requireAuth`).
 * Lists all family groups owned by the signed-in user (creating a default group if none exist)
 * and responds with `{ families }`.
 *
 * @param req - Authenticated request with `req.user.userId`.
 * @param res - Express response returning `{ families }`.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/families', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Receives `{ name }` (min 2 chars), creates a new family group owned by the user,
 * and responds with HTTP 201 `{ family }`.
 *
 * @param req - Authenticated request with family group `name` in `req.body`.
 * @param res - Express response returning the created family record.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/families', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Receives route param `id` and `{ name }` in body, updates the owned family group name,
 * and responds with `{ family }`.
 *
 * @param req - Authenticated request with `:id` param and new `name`.
 * @param res - Express response returning `{ family }` or 400/404 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.put('/families/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Deletes the specified family group (as long as the user keeps at least 1 group)
 * and responds with `{ ok: true }`.
 *
 * @param req - Authenticated request with `:id` route parameter.
 * @param res - Express response confirming deletion or returning 400/404 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.delete('/families/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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

// ==========================================
// Family Members (Protected & Owned)
// ==========================================
/**
 * GET /api/family-members — Protected route (`requireAuth`).
 * Receives optional `?familyId=` query filter and responds with `{ members }` belonging
 * to the authenticated user.
 *
 * @param req - Authenticated request with optional `familyId` query parameter.
 * @param res - Express response returning `{ members }`.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/family-members', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Receives `{ familyId, name, age?, allergies?, dietaryRestrictions?, foodsToAvoid?, nutritionalPreferences? }`,
 * creates a dietary profile in the owned family, and responds with HTTP 201 `{ member }`.
 *
 * @param req - Authenticated request containing new member fields in `req.body`.
 * @param res - Express response returning `{ member }` or 400/403 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/family-members', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Receives `:id` param and updated member fields in `req.body`, and responds with `{ member }`.
 *
 * @param req - Authenticated request with member `:id` and updated dietary fields.
 * @param res - Express response returning updated `{ member }` or 400/404 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.put('/family-members/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Deletes an owned family member profile by `:id` and responds with `{ ok: true }`.
 *
 * @param req - Authenticated request with member `:id` parameter.
 * @param res - Express response confirming deletion or returning 404/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.delete('/family-members/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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

// ==========================================
// Open Food Facts Product Lookups (Protected)
// ==========================================
/**
 * GET /api/products/barcode/:barcode — Protected route (`requireAuth`).
 * Looks up a packaged food barcode on Open Food Facts and responds with `{ found, product, error? }`.
 *
 * @param req - Authenticated request with `:barcode` route parameter.
 * @param res - Express response returning normalized product lookup result.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/products/barcode/:barcode', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const barcode = sanitizeString(req.params.barcode, 24);
    const result = await fetchProductByBarcode(barcode);
    res.json(result);
  } catch (err) {
    console.error('[FamCare] /products/barcode/:barcode failed:', err);
    res.status(500).json({ found: false, product: null, error: 'Failed to query Open Food Facts.' });
  }
});

/**
 * GET /api/products/search — Protected route (`requireAuth`).
 * Receives `?q=` search text (>= 2 chars), queries Open Food Facts, and responds with
 * `{ products, queryUsed, error? }`.
 *
 * @param req - Authenticated request with `q` query string.
 * @param res - Express response returning up to 12 normalized products.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/products/search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = sanitizeString(req.query.q, 80);
    if (!q || q.length < 2) {
      res.status(400).json({ error: 'Please provide at least 2 characters to search Open Food Facts.' });
      return;
    }
    const result = await searchOpenFoodFactsProducts(q, { pageSize: 12 });
    res.json(result);
  } catch (err) {
    console.error('[FamCare] /products/search failed:', err);
    res.status(500).json({ products: [], queryUsed: '', error: 'Failed to search Open Food Facts.' });
  }
});

/**
 * GET /api/products/ifct-search — Protected route (`requireAuth`).
 * Receives `?q=` query text (>= 2 chars), fuzzy-searches IFCT 2017 and Indian dishes datasets,
 * and responds with `{ results, queryUsed }`.
 *
 * @param req - Authenticated request with `q` query string.
 * @param res - Express response returning matched IFCT/dish items with match scores.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/products/ifct-search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = sanitizeString(req.query.q, 80);
    if (!q || q.length < 2) {
      res.status(400).json({ error: 'Please provide at least 2 characters to search IFCT.' });
      return;
    }
    const results = searchIFCT(q, 5);
    res.json({ results, queryUsed: q });
  } catch (err) {
    console.error('IFCT search error:', err);
    res.status(500).json({ results: [], queryUsed: '', error: 'Failed to search IFCT 2017 database.' });
  }
});

// ==========================================
// Gemini Vision OCR Extraction Route
// ==========================================
/**
 * POST /api/ocr/extract — Protected route (`requireAuth`).
 * Receives `{ imageBase64, mimeType }` (JPEG/PNG/WebP up to ~1.5 MB decoded), sends the
 * label photo to Gemini Vision with a strict anti-hallucination prompt and 25s timeout,
 * and responds with sanitized `{ extraction }` (nutrients per 100g/ml, unreadable parts, confidence).
 *
 * @param req - Authenticated request carrying base64-encoded label photo and MIME type.
 * @param res - Express response returning `{ extraction }` or 400/500/503 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/ocr/extract', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawMime = req.body?.mimeType;
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (typeof rawMime !== 'string' || !allowedMimes.includes(rawMime)) {
      res.status(400).json({ error: 'Invalid mimeType. Must be image/jpeg, image/png, or image/webp.' });
      return;
    }
    const mimeType = rawMime as 'image/jpeg' | 'image/png' | 'image/webp';

    const rawBase64 = req.body?.imageBase64;
    if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
      res.status(400).json({ error: 'Missing imageBase64 payload.' });
      return;
    }

    // Strip data URL prefix if sent
    const base64Data = rawBase64.replace(/^data:[a-zA-Z0-9/+-]+;base64,/, '').trim();
    // Validate decoded size <= ~1.5 MB (1.5 * 1024 * 1024 = 1,572,864 bytes)
    // Estimate decoded binary byte count from base64 length (~3/4 ratio) to cap uploads near 1.5 MB
    const approxDecodedBytes = (base64Data.length * 3) / 4;
    if (approxDecodedBytes > 1.6 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size exceeds the 1.5 MB limit. Please resize before uploading.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API client is not configured on the server.' });
      return;
    }

    const visionModel = process.env.GEMINI_VISION_MODEL?.trim() || process.env.GEMINI_AGENT_MODEL?.trim() || 'gemini-4-hydrogen';
    const visionPrompt = `You transcribe food packaging labels. Transcribe ONLY text that is actually visible. Never guess, infer, or complete missing text. If part of a word, number, or ingredient list is cut off, hidden, blurred or unreadable, write [unreadable] in its place. Do not add allergens or ingredients that are not printed. For nutrition, use the PER 100 g / PER 100 ml column, not the per-serving column. Return null for any value you cannot read. Return JSON only: {productName, brand, ingredientsText, allergensText, additivesText, servingSize, servingsPerPack, per100: {energyKcal, protein, carbohydrates, sugars, addedSugars, fat, saturatedFat, transFat, sodiumMg, fiber}, unitBasis ('100 g' | '100 ml' | null), unreadableParts: string[], confidence: 'high' | 'medium' | 'low'}.`;

    const response = await withTimeout(
      ai.models.generateContent({
        model: visionModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: base64Data,
                  mimeType,
                },
              },
              {
                text: visionPrompt,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
        },
      }),
      25000,
      'Gemini Vision Extraction'
    );

    const rawText = (response.text || '').trim();
    if (!rawText) {
      res.status(500).json({ error: 'Gemini vision model returned an empty response.' });
      return;
    }

    // Clean code fences if any
    const cleanedJsonText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(cleanedJsonText);
    } catch (err) {
      console.error('[FamCare] /ocr/extract failed:', err);
      res.status(500).json({ error: 'Failed to parse JSON response from Gemini vision model.' });
      return;
    }

    /**
     * Parses a numeric nutrient field from Gemini Vision JSON, stripping units/text if string
     * and rejecting negative or non-finite values.
     *
     * @param v - Raw parsed JSON field value.
     * @returns Non-negative number rounded to 2 decimal places, or `null` when unreadable/absent.
     */
    // Coerce and sanitize parsed structure
    const parseNum = (v: unknown): number | null => {
      if (v === null || v === undefined || v === '') return null;
      if (typeof v === 'string') {
        const cleaned = v.replace(/[^0-9.-]/g, '');
        const n = Number(cleaned);
        return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
      }
      const num = Number(v);
      return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
    };

    /**
     * Trims and truncates an optional string field from Gemini Vision JSON.
     *
     * @param v - Raw JSON field value.
     * @param maxLen - Maximum character limit (defaults to 3000).
     * @returns Trimmed string or `null` if empty/non-string.
     */
    const parseStr = (v: unknown, maxLen = 3000): string | null => {
      if (typeof v !== 'string' || !v.trim()) return null;
      return v.trim().slice(0, maxLen);
    };

    const rawPer100 = (parsed.per100 && typeof parsed.per100 === 'object')
      ? (parsed.per100 as Record<string, unknown>)
      : {};

    const per100 = {
      energyKcal: parseNum(rawPer100.energyKcal),
      protein: parseNum(rawPer100.protein),
      carbohydrates: parseNum(rawPer100.carbohydrates),
      sugars: parseNum(rawPer100.sugars),
      addedSugars: parseNum(rawPer100.addedSugars),
      fat: parseNum(rawPer100.fat),
      saturatedFat: parseNum(rawPer100.saturatedFat),
      transFat: parseNum(rawPer100.transFat),
      sodiumMg: parseNum(rawPer100.sodiumMg),
      fiber: parseNum(rawPer100.fiber),
    };

    const rawUnreadable = Array.isArray(parsed.unreadableParts)
      ? parsed.unreadableParts.map((u) => parseStr(u, 200)).filter(Boolean) as string[]
      : [];

    const rawUnit = typeof parsed.unitBasis === 'string' ? parsed.unitBasis.trim().toLowerCase() : '';
    const unitBasis: '100 g' | '100 ml' | null =
      rawUnit.includes('ml') ? '100 ml' : rawUnit.includes('g') ? '100 g' : null;

    const rawConfidence = typeof parsed.confidence === 'string' ? parsed.confidence.trim().toLowerCase() : 'medium';
    const confidence: 'high' | 'medium' | 'low' =
      rawConfidence === 'high' || rawConfidence === 'low' ? rawConfidence : 'medium';

    const extraction = {
      productName: parseStr(parsed.productName, 200),
      brand: parseStr(parsed.brand, 150),
      ingredientsText: parseStr(parsed.ingredientsText, 4000),
      allergensText: parseStr(parsed.allergensText, 500),
      additivesText: parseStr(parsed.additivesText, 500),
      servingSize: parseStr(parsed.servingSize, 100),
      servingsPerPack: parseStr(parsed.servingsPerPack, 50),
      per100,
      unitBasis,
      unreadableParts: rawUnreadable,
      confidence,
    };

    res.json({ extraction });
  } catch (err) {
    console.error('OCR extract error:', err);
    const msg = err instanceof Error ? err.message : 'Failed to extract label via Gemini Vision.';
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// Central Food Intelligence Agent Routes
// ==========================================
/**
 * POST /api/agent/analyze — Protected route (`requireAuth`).
 * Receives `{ taskType, barcode?, product?, familyMemberId?, requestAlternatives?, rawEntryText? }`,
 * verifies family member ownership, runs `runFoodIntelligenceAgent`, and responds with `{ report }`.
 *
 * @param req - Authenticated request specifying analysis mode and target item/member.
 * @param res - Express response returning `{ report }` or 400/403/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/agent/analyze', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const taskType = req.body?.taskType;
    if (taskType !== 'barcode_analysis' && taskType !== 'ocr_analysis' && taskType !== 'manual_analysis') {
      res.status(400).json({ error: 'Invalid analysis taskType.' });
      return;
    }

    const familyMemberId = sanitizeString(req.body?.familyMemberId, 40);
    let familyMember = null;
    if (familyMemberId) {
      familyMember = await db.familyMembers.findOwnedById(familyMemberId, req.user!.userId);
      if (!familyMember) {
        res.status(403).json({ error: 'Selected family member is not authorized for this account.' });
        return;
      }
    }

    const requestAlternatives = Boolean(req.body?.requestAlternatives);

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
        requestAlternatives,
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
        requestAlternatives,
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
      requestAlternatives,
      rawEntryText,
    });
    res.json({ report });
  } catch (err) {
    console.error('Agent analyze error:', err);
    res.status(500).json({ error: 'Food Intelligence Agent encountered an error while analyzing the product.' });
  }
});

/**
 * POST /api/agent/alternatives — Protected route (`requireAuth`).
 * Receives `{ product, familyMemberId?, query? }`, searches Open Food Facts for candidate
 * swaps, filters out member conflicts and non-healthier options, and responds with `{ alternatives, error }`.
 *
 * @param req - Authenticated request with base product and optional search/member filters.
 * @param res - Express response returning `{ alternatives, error }` or 400/403/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/agent/alternatives', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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

    const familyMemberId = sanitizeString(req.body?.familyMemberId, 40);
    let familyMember = null;
    if (familyMemberId) {
      familyMember = await db.familyMembers.findOwnedById(familyMemberId, req.user!.userId);
      if (!familyMember) {
        res.status(403).json({ error: 'Unauthorized family member selection.' });
        return;
      }
    }

    const customQuery = sanitizeString(req.body?.query, 80);
    const query = customQuery.length >= 2 ? customQuery : deriveAlternativeSearchTerms(product);
    const searchRes = await searchOpenFoodFactsProducts(query, {
      categoryTag: product.category,
      pageSize: 24,
    });

    const alternatives = evaluateAlternativeCandidates(
      product,
      searchRes.products,
      familyMember,
      searchRes.queryUsed
    );

    res.json({ alternatives, error: searchRes.error || null });
  } catch (err) {
    console.error('Error fetching alternatives:', err);
    const msg = err instanceof Error ? err.message : 'Unable to retrieve alternative recommendations.';
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /api/agent/compare — Protected route (`requireAuth`).
 * Receives `{ products, familyMemberId? }` (2 to 4 products), validates ownership of the
 * optional member, executes `runFoodComparisonAgent`, and responds with `{ comparison }`.
 *
 * @param req - Authenticated request containing 2–4 products to compare side by side.
 * @param res - Express response returning `{ comparison }` or 400/403/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/agent/compare', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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

    const familyMemberId = sanitizeString(req.body?.familyMemberId, 40);
    let familyMember = null;
    if (familyMemberId) {
      familyMember = await db.familyMembers.findOwnedById(familyMemberId, req.user!.userId);
      if (!familyMember) {
        res.status(403).json({ error: 'Unauthorized family member selection.' });
        return;
      }
    }

    const comparison = await runFoodComparisonAgent(products, familyMember);
    res.json({ comparison });
  } catch (err) {
    console.error('Compare error:', err);
    res.status(500).json({ error: 'Failed to compare selected products.' });
  }
});

// ==========================================
// Purchase History (Protected & Owned)
// ==========================================
/**
 * GET /api/purchases — Protected route (`requireAuth`).
 * Receives optional `?familyId=` query filter and responds with `{ purchases }` for the user.
 *
 * @param req - Authenticated request with optional `familyId` filter.
 * @param res - Express response returning `{ purchases }`.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/purchases', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Receives purchase fields (`familyId`, `productName`, `quantity`, `unitPrice`, optional member/date),
 * computes `totalPrice`, stores the record, and responds with HTTP 201 `{ purchase }`.
 *
 * @param req - Authenticated request with purchase details in `req.body`.
 * @param res - Express response returning `{ purchase }` or 400/403/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/purchases', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
    let familyMemberName: string | null = null;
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
 * Deletes a saved purchase record by `:id` and responds with `{ ok: true }`.
 *
 * @param req - Authenticated request with purchase `:id` route parameter.
 * @param res - Express response confirming deletion or returning 404/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.delete('/purchases/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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

// ==========================================
// Monthly Budget Tracking (Protected & Owned)
// ==========================================
/**
 * GET /api/budgets/summary — Protected route (`requireAuth`, family ownership checked).
 * Receives `?familyId=` and optional `?month=YYYY-MM`, aggregates monthly spend, remaining
 * balance, category totals, and a 6-month trend, and responds with the summary JSON.
 *
 * @param req - Authenticated request with `familyId` and optional `month` query parameters.
 * @param res - Express response returning budget KPIs, category breakdown, and trend array.
 * @returns Promise resolving after response is sent.
 */
apiRouter.get('/budgets/summary', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 * Receives `{ familyId, month, budgetLimit, currency? }` (`month` in `YYYY-MM` format),
 * creates or updates the monthly spending limit, and responds with `{ budget }`.
 *
 * @param req - Authenticated request carrying monthly budget limit settings.
 * @param res - Express response returning `{ budget }` or 400/403/500 errors.
 * @returns Promise resolving after response is sent.
 */
apiRouter.post('/budgets', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
