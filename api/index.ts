/**
 * Serverless API entry point (for example, Vercel `/api/*` deployments).
 * Creates an Express application, mounts all routes from `server/routes/api.ts`,
 * ensures MongoDB connects once via `server/db/store.ts`, and forwards incoming requests.
 */
import express from 'express';
import type { Request, Response } from 'express';
import { initializeDatabase } from '../server/db/store.ts';
import { getJwtSecret } from '../server/middleware/auth.ts';
import { apiRouter } from '../server/routes/api.ts';
import { securityHeaders } from '../server/middleware/security.ts';
import { resolveAppUrl } from '../server/services/email.ts';

const app = express();

// Hide the `X-Powered-By: Express` header and allow up to 2 MB JSON payloads (needed for base64 label images).
app.disable('x-powered-by');
// Vercel sits behind exactly one proxy hop; trusting it makes `req.ip` the real client IP (SEC-03).
app.set('trust proxy', 1);
app.use(securityHeaders);
app.use('/api/voice/transcribe', express.json({ limit: '8mb' }));
app.use((req, res, next) => {
  if (req.path === '/api/voice/transcribe') return next();
  return express.json({ limit: '2mb' })(req, res, next);
});

// Mount all REST API endpoints (auth, families, members, products, analysis, purchases, budgets).
app.use('/api', apiRouter);

/**
 * Fallback Express handler (ALL `/api/*`, no authentication required).
 * Catches any `/api/...` URL not matched by `apiRouter` and returns a `404` JSON error.
 *
 * @param _req - Unused Express request object.
 * @param res - Express response used to send the 404 JSON error.
 * @returns The HTTP 404 JSON response.
 */
app.use('/api', (_req, res) => {
res.status(404).json({ error: 'API endpoint not found.' });
});

// Reuse a single database connection promise across warm serverless requests.
let initializationPromise: Promise<void> | null = null;

/**
 * Lazily connects to the database once per serverless instance and verifies MongoDB mode.
 * Caches the promise so concurrent requests share the same startup attempt, and resets it
 * on failure so later requests can retry instead of staying stuck in a rejected state.
 *
 * @returns Promise that resolves once MongoDB initialization succeeds.
 */
async function initialize() {
if (!initializationPromise) {
initializationPromise = Promise.resolve().then(() => {
  // Refuse serverless startup in production unless JWT_SECRET and APP_URL are configured.
  getJwtSecret();
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
    resolveAppUrl();
  }
  return initializeDatabase();
}).then((status) => {
console.log(`[FamCare] Database: ${status.mode} — ${status.notice}`);

  // Serverless environments do not have a persistent local filesystem, so require MongoDB.
  if (status.mode !== 'mongodb') {
    throw new Error(
      `MongoDB is required in production. ${status.notice}`
    );
  }
}).catch((error) => {
  // Clear the cached promise if startup fails so the next request tries connecting again.
  initializationPromise = null;
  throw error;
});

}

await initializationPromise;
}

/**
 * Default serverless HTTP handler (ALL `/api/*`; authentication is handled inside `apiRouter`).
 * Ensures the database is initialized before delegating the request and response to Express,
 * returning HTTP `503` if the database connection cannot be established.
 *
 * @param req - Incoming HTTP request forwarded by the serverless runtime.
 * @param res - Outgoing HTTP response object.
 * @returns Express handler result or a `503` JSON error response on startup failure.
 */
export default async function handler(req: Request, res: Response) {
try {
await initialize();
return app(req, res);
} catch (error) {
console.error('[FamCare] Server initialization failed:', error);

return res.status(503).json({
  error: 'Database connection unavailable. Please try again later.'
});

}
}