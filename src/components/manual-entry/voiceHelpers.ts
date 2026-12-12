/**
 * Pure helper functions for microphone permission error mapping, Web Speech vs.
 * server-side MediaRecorder mode selection, and MIME-type negotiation.
 */

export type VoiceInputMode = 'native_speech' | 'server_transcribe' | 'unsupported';

export interface VoiceCapabilities {
  hasSpeechRecognition: boolean;
  hasMediaRecorder: boolean;
  forceServerFallback?: boolean;
}

export interface MappedMicError {
  kind: 'denied' | 'not_found' | 'in_use' | 'insecure_context' | 'unsupported' | 'unknown';
  message: string;
}

/**
 * Maps `getUserMedia` / `Permissions` / `SpeechRecognition` errors to clear, actionable user messages.
 */
export function mapMicrophoneError(err: unknown): MappedMicError {
  const name =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'name' in err && typeof (err as { name: unknown }).name === 'string'
        ? (err as { name: string }).name
        : '';
  const lower = name.toLowerCase();

  if (lower === 'notallowederror' || lower === 'permissiondeniederror' || lower === 'not-allowed') {
    return {
      kind: 'denied',
      message:
        "Allow the microphone from the lock icon in the address bar, or in Brave's site settings, then reload.",
    };
  }
  if (lower === 'notfounderror' || lower === 'devicesnotfounderror' || lower === 'audio-capture') {
    return {
      kind: 'not_found',
      message: 'No microphone was found on this device. Connect a microphone or type your list below.',
    };
  }
  if (lower === 'notreadableerror' || lower === 'trackstarterror') {
    return {
      kind: 'in_use',
      message: 'Microphone is in use by another app. Close other apps using the mic and try again.',
    };
  }
  if (lower === 'securityerror') {
    return {
      kind: 'insecure_context',
      message: 'Microphone requires HTTPS or localhost. Use http://localhost:3000 instead of a LAN IP.',
    };
  }
  if (lower === 'notsupportederror' || lower === 'no_getusermedia') {
    return {
      kind: 'unsupported',
      message: 'Microphone capture is not supported in this browser. You can still type your list below.',
    };
  }
  return {
    kind: 'unknown',
    message: 'Could not access the microphone. Check your browser permissions or type your list below.',
  };
}

/**
 * Returns `true` when a native Web Speech API error indicates the browser blocks online
 * recognition (such as Brave failing with `network` or `service-not-allowed`).
 */
export function shouldFallbackToServerTranscription(errorCode: string): boolean {
  const code = errorCode.trim().toLowerCase();
  return code === 'network' || code === 'service-not-allowed';
}

/**
 * Chooses the active voice input mode: native Web Speech API when available and not failed,
 * otherwise `MediaRecorder` + `/api/voice/transcribe` server fallback.
 */
export function selectVoiceInputMode(capabilities: VoiceCapabilities): VoiceInputMode {
  if (!capabilities.forceServerFallback && capabilities.hasSpeechRecognition) {
    return 'native_speech';
  }
  if (capabilities.hasMediaRecorder) {
    return 'server_transcribe';
  }
  return 'unsupported';
}

const PREFERRED_RECORDING_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/aac',
] as const;

/**
 * Picks the best supported `MediaRecorder` MIME type (preferring `audio/webm;codecs=opus`,
 * with Safari/iOS `audio/mp4` fallback).
 */
export function pickSupportedRecordingMimeType(
  isTypeSupported?: (mime: string) => boolean
): string {
  if (typeof isTypeSupported !== 'function') return '';
  for (const mime of PREFERRED_RECORDING_MIMES) {
    try {
      if (isTypeSupported(mime)) return mime;
    } catch {
      // Ignore probe errors
    }
  }
  return '';
}
