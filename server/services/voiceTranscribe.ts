/**
 * Server-side voice transcription service for browsers (such as Brave) where the Web Speech API
 * is unavailable or blocked. Sends only the spoken grocery-list audio to Gemini with a 25s
 * timeout, never attaches any family or health data, and never stores or logs audio content.
 */
import type { MockableGeminiClient } from './agent/types.ts';
import { AGENT_MODEL, getGeminiClient, withTimeout } from './agent/client.ts';

export const MAX_VOICE_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VOICE_DURATION_SECONDS = 65; // ~60s clip + small tolerance

export const ALLOWED_VOICE_MIME_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-m4a',
  'audio/aac',
] as const;

export type VoiceLanguage = 'en-IN' | 'ml-IN';

export type VoiceTranscribeResult =
  | { ok: true; transcript: string; language: VoiceLanguage }
  | { ok: false; statusCode: 400 | 413 | 500 | 503; error: string };

/**
 * Strips codec parameters (e.g. `audio/webm;codecs=opus` -> `audio/webm`) and validates
 * against `ALLOWED_VOICE_MIME_TYPES`.
 */
export function normalizeAllowedAudioMime(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const baseMime = rawMime.split(';')[0].trim().toLowerCase();
  if ((ALLOWED_VOICE_MIME_TYPES as readonly string[]).includes(baseMime)) {
    return baseMime;
  }
  return null;
}

/**
 * Validates audio payload size, MIME type, language, and optional duration before calling Gemini.
 */
export function validateVoiceTranscribeInput(input: {
  audioBase64?: unknown;
  mimeType?: unknown;
  language?: unknown;
  durationSeconds?: unknown;
}):
  | { ok: true; cleanBase64: string; mimeType: string; language: VoiceLanguage }
  | { ok: false; statusCode: 400 | 413; error: string } {
  const mimeType = normalizeAllowedAudioMime(input.mimeType);
  if (!mimeType) {
    return {
      ok: false,
      statusCode: 400,
      error: `Unsupported audio mimeType. Allowed: ${ALLOWED_VOICE_MIME_TYPES.join(', ')}.`,
    };
  }

  if (typeof input.audioBase64 !== 'string' || !input.audioBase64.trim()) {
    return { ok: false, statusCode: 400, error: 'Missing audioBase64 payload.' };
  }

  const cleanBase64 = input.audioBase64.replace(/^data:audio\/[a-z0-9.+-]+(?:;[^,]+)?;base64,/i, '').trim();
  if (!cleanBase64) {
    return { ok: false, statusCode: 400, error: 'Audio payload is empty.' };
  }

  const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (estimatedBytes > MAX_VOICE_AUDIO_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'Audio recording exceeds the 5 MB maximum size limit.',
    };
  }

  if (
    typeof input.durationSeconds === 'number' &&
    Number.isFinite(input.durationSeconds) &&
    input.durationSeconds > MAX_VOICE_DURATION_SECONDS
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Audio recording exceeds the 60-second maximum duration.',
    };
  }

  const language: VoiceLanguage = input.language === 'ml-IN' ? 'ml-IN' : 'en-IN';
  return { ok: true, cleanBase64, mimeType, language };
}

/**
 * Transcribes a short spoken grocery list using Gemini multimodal audio input.
 * Privacy: sends ONLY the audio clip and language instruction—zero user/family/health data.
 *
 * @param input - Audio base64, MIME type, language (`en-IN` | `ml-IN`), optional duration, and test AI override.
 * @returns Transcript text or an HTTP-friendly error result.
 */
export async function transcribeGroceryAudio(input: {
  audioBase64?: unknown;
  mimeType?: unknown;
  language?: unknown;
  durationSeconds?: unknown;
  aiClient?: MockableGeminiClient | null;
}): Promise<VoiceTranscribeResult> {
  const validated = validateVoiceTranscribeInput(input);
  if (validated.ok === false) {
    return validated;
  }

  const ai = input.aiClient !== undefined ? input.aiClient : getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      statusCode: 503,
      error:
        'Server voice transcription is unavailable because GEMINI_API_KEY is not configured. Please type your grocery list instead.',
    };
  }

  const languageInstruction =
    validated.language === 'ml-IN'
      ? 'The speaker is dictating a grocery list in Malayalam (ml-IN), possibly with English product names. Transcribe Malayalam words in Malayalam script (മലയാളം) and English brand/product names naturally.'
      : 'The speaker is dictating a grocery list in Indian English (en-IN). Transcribe clearly in English.';

  const prompt = [
    'Transcribe this spoken grocery list accurately.',
    languageInstruction,
    'Return ONLY the plain spoken transcript text (separate distinct items with commas if appropriate).',
    'Do not add commentary, markdown, bullet points, or explanations. If no speech is audible, return an empty string.',
  ].join(' ');

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: AGENT_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: validated.mimeType,
                  data: validated.cleanBase64,
                },
              },
            ],
          },
        ],
      }),
      25000,
      'Gemini voice transcription'
    );

    const transcript = (response.text || '').trim();
    return {
      ok: true,
      transcript,
      language: validated.language,
    };
  } catch (err) {
    console.error('[FamCare Voice Transcribe] Gemini error:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      statusCode: 503,
      error: 'Voice transcription failed temporarily. Please type your grocery list instead.',
    };
  }
}
