/**
 * Shared Google Gemini SDK client factory, agent runtime configuration constants,
 * and timeout wrapper helper (`withTimeout`).
 * Imported by `geminiRunner.ts`, `server/services/ocrVision.ts`, and re-exported by `foodIntelligenceAgent.ts`.
 */
import { GoogleGenAI } from '@google/genai';

export const AGENT_MODEL = process.env.GEMINI_AGENT_MODEL?.trim() || 'gemini-4-hydrogen';

const parsedMaxTurns = Number(process.env.AGENT_MAX_TURNS);
export const MAX_GEMINI_TURNS =
  Number.isFinite(parsedMaxTurns) && parsedMaxTurns >= 1
    ? Math.min(20, Math.floor(parsedMaxTurns))
    : 8;

const parsedDeadlineMs = Number(process.env.AGENT_GLOBAL_DEADLINE_MS);
export const AGENT_GLOBAL_DEADLINE_MS =
  Number.isFinite(parsedDeadlineMs) && parsedDeadlineMs >= 5000
    ? Math.min(120000, Math.floor(parsedDeadlineMs))
    : 45000;

export const GEMINI_TURN_TIMEOUT_MS = 10000;

/**
 * Creates a configured Google Gemini SDK client when `GEMINI_API_KEY` is present and
 * not the placeholder string; otherwise returns `null` to trigger deterministic mode.
 *
 * @returns `GoogleGenAI` client instance, or `null` if Gemini is unconfigured.
 */
export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Races an async promise against a millisecond timer so external LLM/API calls cannot
 * hang indefinitely, clearing the timer as soon as either settles.
 *
 * @param promise - Async operation to bound.
 * @param ms - Timeout duration in milliseconds.
 * @param label - Human-readable operation label used in timeout error messages.
 * @returns Resolved value of `promise` if it finishes before `ms`.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms} ms.`));
    }, ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
