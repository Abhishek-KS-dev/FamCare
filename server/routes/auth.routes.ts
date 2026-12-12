/**
 * Health check and authentication routes (`/health`, `/auth/register`, `/auth/verify-email`,
 * `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password`,
 * `/auth/login`, `/auth/me`, `/auth/profile`, `/auth/password`).
 * Mounted at `/` on `apiRouter` in `server/routes/index.ts`.
 */
import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import { db, getStorageStatus } from '../db/store.ts';
import { requireAuth, signToken, type AuthenticatedRequest } from '../middleware/auth.ts';
import { resolveAppUrl, sendPasswordResetEmail, sendVerificationEmail } from '../services/email.ts';
import {
  createSingleUseToken,
  getDummyPasswordHash,
  hashAuthToken,
  RESET_TOKEN_TTL_MS,
  VERIFICATION_TOKEN_TTL_MS,
} from '../utils/authTokens.ts';
import {
  checkAuthRateLimit,
  clearAuthRateLimitEmail,
  recordAuthRateLimitHit,
} from '../utils/rateLimit.ts';
import { sanitizeString } from '../utils/sanitize.ts';

export const authRouter = Router();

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
 * GET /api/health — Public health check (no auth required).
 */
authRouter.get('/health', (_req, res: Response) => {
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

/**
 * POST /api/auth/register — Public route (no auth required).
 */
authRouter.post('/auth/register', async (req, res: Response) => {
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
 */
authRouter.get('/auth/verify-email', async (req, res: Response) => {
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
 */
authRouter.post('/auth/verify-email', async (req, res: Response) => {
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
 */
authRouter.post('/auth/resend-verification', async (req, res: Response) => {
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
 */
authRouter.post('/auth/forgot-password', async (req, res: Response) => {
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
 */
authRouter.post('/auth/reset-password', async (req, res: Response) => {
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
 * POST /api/auth/login — Public route, rate-limited on failed attempts.
 */
authRouter.post('/auth/login', async (req, res: Response) => {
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
 */
authRouter.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 */
authRouter.put('/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
 */
authRouter.put('/auth/password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
