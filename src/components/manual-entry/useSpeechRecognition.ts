/**
 * React hook for multi-item grocery voice dictation in `QuickTextPanel`.
 * Requests microphone permission cleanly from user gestures via `getUserMedia`,
 * uses the Web Speech API when available, and automatically falls back to
 * `MediaRecorder` + `POST /api/voice/transcribe` (Gemini audio) on browsers like Brave
 * where online `SpeechRecognition` is missing or blocked (`network` / `service-not-allowed`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api.ts';
import {
  DEFAULT_SPEECH_LANGUAGE,
  SPEECH_LANGUAGES,
  type SpeechLanguageCode,
} from './constants.ts';
import {
  mapMicrophoneError,
  pickSupportedRecordingMimeType,
  selectVoiceInputMode,
  shouldFallbackToServerTranscription,
  type VoiceInputMode,
} from './voiceHelpers.ts';

export { SPEECH_LANGUAGES, type SpeechLanguageCode, type VoiceInputMode };

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

interface UseSpeechRecognitionOptions {
  language: SpeechLanguageCode;
  onFinalSegment: (segment: string) => void;
  onLanguageFallback?: (fallbackLang: SpeechLanguageCode) => void;
}

const MAX_RECORDING_MS = 60_000;
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.readAsDataURL(blob);
  });
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore track teardown errors
    }
  }
}

/**
 * Provides continuous Web Speech API dictation with automatic `MediaRecorder` + Gemini
 * server transcription fallback for Brave and unsupported browsers.
 */
export function useSpeechRecognition({
  language,
  onFinalSegment,
  onLanguageFallback,
}: UseSpeechRecognitionOptions) {
  const getConstructor = (): SpeechRecognitionConstructor | null => {
    if (typeof window === 'undefined') return null;
    const w = window as WindowWithSpeech;
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  };

  const hasSpeechRecognition = Boolean(getConstructor());
  const hasMediaRecorder =
    typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined';

  const [forceServerFallback, setForceServerFallback] = useState(false);
  const voiceMode: VoiceInputMode = selectVoiceInputMode({
    hasSpeechRecognition,
    hasMediaRecorder,
    forceServerFallback,
  });
  const isSupported = voiceMode !== 'unsupported';

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [languageFallbackHint, setLanguageFallbackHint] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingStartMsRef = useRef<number>(0);
  const maxDurationTimerRef = useRef<number | null>(null);
  const wantListeningRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const onFinalSegmentRef = useRef(onFinalSegment);
  const onLanguageFallbackRef = useRef(onLanguageFallback);
  const languageRef = useRef(language);

  useEffect(() => {
    onFinalSegmentRef.current = onFinalSegment;
  }, [onFinalSegment]);

  useEffect(() => {
    onLanguageFallbackRef.current = onLanguageFallback;
  }, [onLanguageFallback]);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  const clearRestartTimer = () => {
    if (restartTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const clearMaxDurationTimer = () => {
    if (maxDurationTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
  };

  const stopRecordingSession = useCallback(() => {
    clearMaxDurationTimer();
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop();
      } catch {
        stopMediaStream(mediaStreamRef.current);
        mediaStreamRef.current = null;
      }
    } else {
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
    }
    setIsListening(false);
  }, []);

  const stopListening = useCallback(() => {
    wantListeningRef.current = false;
    clearRestartTimer();
    setInterimTranscript('');

    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if the browser already closed the session.
      }
    }

    stopRecordingSession();
  }, [stopRecordingSession]);

  const triggerLanguageFallback = useCallback((failedLang: string) => {
    const langMeta = SPEECH_LANGUAGES.find((entry) => entry.code === failedLang);
    const label = langMeta ? langMeta.label : failedLang;
    setLanguageFallbackHint(
      `${label} voice recognition is not supported by this browser; switched back to English (${DEFAULT_SPEECH_LANGUAGE}).`
    );
    languageRef.current = DEFAULT_SPEECH_LANGUAGE;
    onLanguageFallbackRef.current?.(DEFAULT_SPEECH_LANGUAGE);
  }, []);

  const startServerRecording = useCallback(async (existingStream?: MediaStream) => {
    if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
      setSpeechError(mapMicrophoneError('NotSupportedError').message);
      setIsListening(false);
      wantListeningRef.current = false;
      return;
    }

    let stream = existingStream ?? null;
    if (!stream) {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setSpeechError(mapMicrophoneError('no_getusermedia').message);
        setIsListening(false);
        wantListeningRef.current = false;
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        const mapped = mapMicrophoneError(err);
        if (mapped.kind === 'denied') setPermissionDenied(true);
        setSpeechError(mapped.message);
        setIsListening(false);
        wantListeningRef.current = false;
        return;
      }
    }

    mediaStreamRef.current = stream;
    recordedChunksRef.current = [];
    const mimeType = pickSupportedRecordingMimeType((m) => MediaRecorder.isTypeSupported(m));
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 })
        : new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    } catch {
      recorder = new MediaRecorder(stream);
    }

    mediaRecorderRef.current = recorder;
    recordingStartMsRef.current = Date.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };

    recorder.onerror = () => {
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      setIsListening(false);
      wantListeningRef.current = false;
      setSpeechError('Audio recording failed. Please try again or type your list below.');
    };

    recorder.onstop = async () => {
      clearMaxDurationTimer();
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;

      const chunks = recordedChunksRef.current;
      recordedChunksRef.current = [];
      const activeMime = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type: activeMime });
      const durationSeconds = Math.max(1, Math.round((Date.now() - recordingStartMsRef.current) / 1000));

      if (blob.size === 0) {
        setIsListening(false);
        return;
      }
      if (blob.size > MAX_AUDIO_BYTES) {
        setIsListening(false);
        setSpeechError('Recording exceeded 5 MB. Please record a shorter clip.');
        return;
      }

      setIsTranscribing(true);
      setSpeechError(null);
      try {
        const audioBase64 = await blobToBase64(blob);
        const activeLang: 'en-IN' | 'ml-IN' =
          languageRef.current === 'ml-IN' ? 'ml-IN' : 'en-IN';
        const res = await api.transcribeVoice({
          audioBase64,
          mimeType: activeMime,
          language: activeLang,
          durationSeconds,
        });
        const cleanTranscript = res.transcript.trim();
        if (cleanTranscript) {
          onFinalSegmentRef.current(cleanTranscript);
        } else {
          setSpeechError('No speech was detected in that recording. Please try again.');
        }
      } catch (err) {
        setSpeechError(
          err instanceof Error
            ? err.message
            : 'Voice transcription failed. Please type your grocery list below.'
        );
      } finally {
        setIsTranscribing(false);
      }
    };

    recorder.start(250);
    setIsListening(true);
    clearMaxDurationTimer();
    maxDurationTimerRef.current = window.setTimeout(() => {
      stopRecordingSession();
    }, MAX_RECORDING_MS);
  }, [stopRecordingSession]);

  const startRecognitionInstance = useCallback(() => {
    const Ctor = getConstructor();
    if (!Ctor) {
      if (hasMediaRecorder) {
        setForceServerFallback(true);
        void startServerRecording();
        return;
      }
      setSpeechError(mapMicrophoneError('NotSupportedError').message);
      setIsListening(false);
      wantListeningRef.current = false;
      return;
    }

    const activeLang = SPEECH_LANGUAGES.some((l) => l.code === languageRef.current)
      ? languageRef.current
      : DEFAULT_SPEECH_LANGUAGE;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = activeLang;

    rec.onresult = (event) => {
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript || '';
        if (!transcript) continue;

        if (result.isFinal) {
          const cleanFinal = transcript.trim();
          if (cleanFinal) {
            setInterimTranscript('');
            onFinalSegmentRef.current(cleanFinal);
          }
        } else {
          interimChunk += transcript;
        }
      }
      if (interimChunk.trim()) {
        setInterimTranscript(interimChunk.trim());
      } else if (interimChunk === '') {
        setInterimTranscript('');
      }
    };

    rec.onerror = (event) => {
      if (shouldFallbackToServerTranscription(event.error) && hasMediaRecorder) {
        // Brave blocks Google's online speech recognition with 'network' or 'service-not-allowed'
        rec.onend = null;
        recognitionRef.current = null;
        setForceServerFallback(true);
        setSpeechError(null);
        setLanguageFallbackHint(
          'Browser online speech recognition is unavailable here; switched to server voice transcription.'
        );
        void startServerRecording();
        return;
      }

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setPermissionDenied(true);
        setSpeechError(mapMicrophoneError('NotAllowedError').message);
        wantListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        return;
      }

      if (event.error === 'language-not-supported' && activeLang !== DEFAULT_SPEECH_LANGUAGE) {
        triggerLanguageFallback(activeLang);
        return;
      }

      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }

      if (event.error === 'audio-capture') {
        setSpeechError(mapMicrophoneError('NotFoundError').message);
        wantListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        return;
      }

      setSpeechError(`Voice recognition error (${event.error}). You can keep typing anytime.`);
    };

    rec.onend = () => {
      setInterimTranscript('');
      recognitionRef.current = null;
      if (wantListeningRef.current) {
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (wantListeningRef.current) {
            startRecognitionInstance();
          }
        }, 180);
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      if (activeLang !== DEFAULT_SPEECH_LANGUAGE) {
        triggerLanguageFallback(activeLang);
        startRecognitionInstance();
        return;
      }
      wantListeningRef.current = false;
      setIsListening(false);
      setSpeechError('Could not start microphone dictation. Please try again.');
    }
  }, [hasMediaRecorder, startServerRecording, triggerLanguageFallback]);

  /**
   * Requests microphone permission directly from the user gesture (`getUserMedia({ audio: true })`),
   * checks `navigator.permissions` when available, and starts either native SpeechRecognition or
   * server-side MediaRecorder transcription.
   */
  const startListening = useCallback(async () => {
    if (!isSupported || isTranscribing) return;
    setSpeechError(null);
    setLanguageFallbackHint(null);
    setPermissionDenied(false);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setSpeechError(mapMicrophoneError('no_getusermedia').message);
      return;
    }

    // Pre-check Permissions API when supported
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (perm.state === 'denied') {
          setPermissionDenied(true);
          setSpeechError(mapMicrophoneError('NotAllowedError').message);
          return;
        }
      } catch {
        // Some browsers reject 'microphone' in permissions.query; proceed to getUserMedia directly.
      }
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const mapped = mapMicrophoneError(err);
      if (mapped.kind === 'denied') {
        setPermissionDenied(true);
      }
      setSpeechError(mapped.message);
      return;
    }

    wantListeningRef.current = true;

    if (voiceMode === 'server_transcribe') {
      await startServerRecording(stream);
      return;
    }

    // Native SpeechRecognition manages its own audio stream; stop probe tracks immediately.
    stopMediaStream(stream);
    setIsListening(true);
    startRecognitionInstance();
  }, [isSupported, isTranscribing, startRecognitionInstance, startServerRecording, voiceMode]);

  // If the user switches language mid-session while native recognition is active, cleanly cycle recognition.
  useEffect(() => {
    if (!wantListeningRef.current || !recognitionRef.current) return;
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    rec.onend = null;
    try {
      rec.stop();
    } catch {
      // Ignore
    }
    startRecognitionInstance();
  }, [language, startRecognitionInstance]);

  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      clearRestartTimer();
      clearMaxDurationTimer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore unmount abort errors
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore unmount stop errors
        }
      }
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
    };
  }, []);

  return {
    isSupported,
    voiceMode,
    isListening,
    isTranscribing,
    interimTranscript,
    permissionDenied,
    speechError,
    languageFallbackHint,
    clearLanguageFallbackHint: () => setLanguageFallbackHint(null),
    startListening,
    stopListening,
  };
}
