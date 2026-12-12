/**
 * Voice transcription routes (`/voice/transcribe`) for server-side grocery-list dictation
 * fallback when the browser's Web Speech API is unavailable or blocked (e.g., Brave).
 * Mounted on `apiRouter` in `server/routes/index.ts`; protected by `requireAuth` and rate-limited.
 */
import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { transcribeGroceryAudio } from '../services/voiceTranscribe.ts';
import { getClientIp } from '../utils/rateLimit.ts';

export const voiceRouter = Router();

const VOICE_RATE_WINDOW_MS = 15 * 60 * 1000;
const VOICE_RATE_MAX_REQUESTS = 20;
const voiceRateBuckets = new Map<string, number[]>();

function checkVoiceRateLimit(userId: string, ip: string): number | null {
  const now = Date.now();
  const keys = [`voice:u:${userId}`, `voice:ip:${ip}`];

  for (const key of keys) {
    const recent = (voiceRateBuckets.get(key) ?? []).filter((ts) => now - ts < VOICE_RATE_WINDOW_MS);
    voiceRateBuckets.set(key, recent);
    if (recent.length >= VOICE_RATE_MAX_REQUESTS) {
      const oldest = recent[0] ?? now;
      return Math.max(1, Math.ceil((VOICE_RATE_WINDOW_MS - (now - oldest)) / 1000));
    }
  }

  for (const key of keys) {
    const recent = voiceRateBuckets.get(key) ?? [];
    recent.push(now);
    voiceRateBuckets.set(key, recent);
  }
  return null;
}

/**
 * POST /api/voice/transcribe — Protected route (`requireAuth`, rate-limited).
 * Accepts `{ audioBase64, mimeType, language, durationSeconds }` and returns `{ transcript, language }`.
 * Never stores audio or logs audio content.
 */
voiceRouter.post('/voice/transcribe', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const retryAfter = checkVoiceRateLimit(req.user!.userId, getClientIp(req));
  if (retryAfter !== null) {
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: `Too many voice transcription requests. Please wait ${retryAfter}s or type your list.`,
    });
    return;
  }

  const result = await transcribeGroceryAudio({
    audioBase64: req.body?.audioBase64,
    mimeType: req.body?.mimeType,
    language: req.body?.language,
    durationSeconds: req.body?.durationSeconds,
  });

  if (result.ok === false) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }

  res.json({
    transcript: result.transcript,
    language: result.language,
  });
});
