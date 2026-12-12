/**
 * Unit tests for voice input permission error mapping, native vs. server-transcription mode
 * selection, `POST /api/voice/transcribe` validation (MIME type, size, duration, auth),
 * and privacy (no health data sent to Gemini).
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import type { MockableGeminiClient } from '../server/services/agent/types.ts';
import {
  MAX_VOICE_AUDIO_BYTES,
  transcribeGroceryAudio,
  validateVoiceTranscribeInput,
} from '../server/services/voiceTranscribe.ts';
import { voiceRouter } from '../server/routes/voice.routes.ts';
import {
  mapMicrophoneError,
  pickSupportedRecordingMimeType,
  selectVoiceInputMode,
  shouldFallbackToServerTranscription,
} from '../src/components/manual-entry/voiceHelpers.ts';

test('mapMicrophoneError maps browser mic errors to clear actionable messages', () => {
  const denied = mapMicrophoneError({ name: 'NotAllowedError' });
  assert.equal(denied.kind, 'denied');
  assert.ok(denied.message.includes('lock icon'));
  assert.ok(denied.message.includes('Brave'));

  const notFound = mapMicrophoneError({ name: 'NotFoundError' });
  assert.equal(notFound.kind, 'not_found');
  assert.ok(notFound.message.toLowerCase().includes('no microphone'));

  const inUse = mapMicrophoneError({ name: 'NotReadableError' });
  assert.equal(inUse.kind, 'in_use');
  assert.ok(inUse.message.toLowerCase().includes('another app'));

  const sec = mapMicrophoneError({ name: 'SecurityError' });
  assert.equal(sec.kind, 'insecure_context');
  assert.ok(sec.message.includes('localhost'));

  const unsupported = mapMicrophoneError('no_getusermedia');
  assert.equal(unsupported.kind, 'unsupported');
});

test('selectVoiceInputMode chooses native vs server fallback and picks supported MIME types', () => {
  assert.equal(
    selectVoiceInputMode({ hasSpeechRecognition: true, hasMediaRecorder: true }),
    'native_speech'
  );
  assert.equal(
    selectVoiceInputMode({
      hasSpeechRecognition: true,
      hasMediaRecorder: true,
      forceServerFallback: true,
    }),
    'server_transcribe'
  );
  assert.equal(
    selectVoiceInputMode({ hasSpeechRecognition: false, hasMediaRecorder: true }),
    'server_transcribe'
  );
  assert.equal(
    selectVoiceInputMode({ hasSpeechRecognition: false, hasMediaRecorder: false }),
    'unsupported'
  );

  assert.equal(shouldFallbackToServerTranscription('network'), true);
  assert.equal(shouldFallbackToServerTranscription('service-not-allowed'), true);
  assert.equal(shouldFallbackToServerTranscription('no-speech'), false);

  assert.equal(
    pickSupportedRecordingMimeType((m) => m === 'audio/webm;codecs=opus' || m === 'audio/mp4'),
    'audio/webm;codecs=opus'
  );
  assert.equal(
    pickSupportedRecordingMimeType((m) => m === 'audio/mp4'),
    'audio/mp4'
  );
});

test('validateVoiceTranscribeInput enforces MIME type, 5MB size limit, and 60s duration', () => {
  const badMime = validateVoiceTranscribeInput({
    audioBase64: 'AAAA',
    mimeType: 'video/mp4',
    language: 'en-IN',
  });
  assert.equal(badMime.ok, false);
  if (badMime.ok === false) assert.equal(badMime.statusCode, 400);

  // Valid codec suffix is accepted and normalized
  const goodCodec = validateVoiceTranscribeInput({
    audioBase64: 'AAAA',
    mimeType: 'audio/webm;codecs=opus',
    language: 'ml-IN',
    durationSeconds: 12,
  });
  assert.equal(goodCodec.ok, true);
  if (goodCodec.ok) {
    assert.equal(goodCodec.mimeType, 'audio/webm');
    assert.equal(goodCodec.language, 'ml-IN');
  }

  // Over 5 MB
  const oversizedChars = Math.ceil(((MAX_VOICE_AUDIO_BYTES + 1024) * 4) / 3);
  const tooBig = validateVoiceTranscribeInput({
    audioBase64: 'A'.repeat(oversizedChars),
    mimeType: 'audio/webm',
    language: 'en-IN',
  });
  assert.equal(tooBig.ok, false);
  if (tooBig.ok === false) assert.equal(tooBig.statusCode, 413);

  // Over 60s
  const tooLong = validateVoiceTranscribeInput({
    audioBase64: 'AAAA',
    mimeType: 'audio/webm',
    durationSeconds: 90,
  });
  assert.equal(tooLong.ok, false);
  if (tooLong.ok === false) assert.equal(tooLong.statusCode, 400);
});

test('transcribeGroceryAudio returns 503 when Gemini missing, and sends zero health data when mocked', async () => {
  const missingAi = await transcribeGroceryAudio({
    audioBase64: 'AAAA',
    mimeType: 'audio/webm;codecs=opus',
    language: 'en-IN',
    aiClient: null,
  });
  assert.equal(missingAi.ok, false);
  if (missingAi.ok === false) assert.equal(missingAi.statusCode, 503);

  const capturedPayloads: unknown[] = [];
  const mockAi: MockableGeminiClient = {
    models: {
      generateContent: async (params: unknown) => {
        capturedPayloads.push(params);
        return { text: '2 കിലോ അരി, അര ലിറ്റർ പാൽ' };
      },
    },
  };

  const okRes = await transcribeGroceryAudio({
    audioBase64: 'AAAA',
    mimeType: 'audio/webm;codecs=opus',
    language: 'ml-IN',
    aiClient: mockAi,
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.transcript, '2 കിലോ അരി, അര ലിറ്റർ പാൽ');
    assert.equal(okRes.language, 'ml-IN');
  }

  const serialized = JSON.stringify(capturedPayloads).toLowerCase();
  for (const forbidden of ['allergy', 'allergies', 'diabetes', 'familymember', 'dietaryrestrictions']) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test('POST /api/voice/transcribe rejects unauthenticated requests with 401', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', voiceRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const addr = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/voice/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-IN' }),
    });
    assert.equal(res.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
