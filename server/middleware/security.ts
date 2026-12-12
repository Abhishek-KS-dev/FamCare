/**
 * Baseline HTTP security headers for every response (API and static files).
 * Implemented by hand (no `helmet` dependency) so the project stays dependency-light.
 * NOTE: a strict Content-Security-Policy is intentionally not set here because Vite dev,
 * Tesseract.js workers and the barcode scanner need a tuned policy; add one after testing.
 */
import type { NextFunction, Request, Response } from 'express';

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Camera (barcode scanner) and microphone (voice grocery dictation) are allowed for our own origin only.
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
}
