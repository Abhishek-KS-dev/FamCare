/**
 * In-memory two-phase sliding-window rate limiter and client IP extraction helpers
 * protecting public authentication endpoints (`/login`, `/forgot-password`, `/resend-verification`).
 * Called by `server/routes/auth.routes.ts`; depends on Express request/response types.
 */
import type { Request, Response } from 'express';

const AUTH_RATE_LIMIT_MAX = 5;
const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

// In-memory sliding window timestamps keyed by `${scope}:ip:${ip}` and `${scope}:email:${email}`.
const authRateLimitBuckets = new Map<string, number[]>();

/**
 * Extracts the client IP address from forwarded headers or socket metadata for rate limiting.
 *
 * @param req - Incoming Express request.
 * @returns Best-effort client IP string.
 */
export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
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
export function recordAuthRateLimitHit(scope: string, req: Request, email?: string, now = Date.now()): void {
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
export function clearAuthRateLimitEmail(scope: string, email?: string): void {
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
export function checkAuthRateLimit(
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
 * Enforces a general sliding-window rate limit for authenticated API routes (for example,
 * `/api/products/quick-parse`), keyed by scope + user ID (and client IP).
 * Sends HTTP `429` with `Retry-After` when the limit is exceeded.
 *
 * @param scope - Route scope identifier (e.g. `'quick-parse'`).
 * @param req - Incoming Express request.
 * @param res - Express response used when returning HTTP 429.
 * @param userId - Authenticated user ID if available, otherwise falls back to client IP.
 * @param maxRequests - Maximum requests allowed inside `windowMs` (default `30`).
 * @param windowMs - Sliding window duration in milliseconds (default `60_000`).
 * @returns `true` if allowed to proceed, or `false` if blocked with HTTP 429.
 */
export function checkRouteRateLimit(
  scope: string,
  req: Request,
  res: Response,
  userId?: string,
  maxRequests = 30,
  windowMs = 60 * 1000
): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const identity = userId ? `user:${userId}` : `ip:${getClientIp(req)}`;
  const key = `route:${scope}:${identity}`;
  const recent = (authRateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);

  if (recent.length >= maxRequests) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    authRateLimitBuckets.set(key, recent);
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: 'Too many requests. Please wait a moment and try again.',
    });
    return false;
  }

  recent.push(now);
  authRateLimitBuckets.set(key, recent);
  return true;
}
