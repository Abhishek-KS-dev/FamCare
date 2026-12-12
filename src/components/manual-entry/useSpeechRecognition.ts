/**
 * React hook wrapping the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)
 * for continuous, append-only multi-item grocery dictation in `QuickTextPanel`.
 * Uses the configurable `SPEECH_LANGUAGES` list in `constants.ts` (default `'en-IN'`),
 * automatically restarts after silence timeouts while listening, and falls back to `'en-IN'`
 * with a helpful hint if the selected language is not supported by the browser.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SPEECH_LANGUAGE,
  SPEECH_LANGUAGES,
  type SpeechLanguageCode,
} from './constants.ts';

export { SPEECH_LANGUAGES, type SpeechLanguageCode };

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

/**
 * Provides controlled continuous Web Speech API dictation state and start/stop controls.
 *
 * @param options - Active BCP-47 speech language, finalized-phrase callback, and fallback callback.
 * @returns Browser support flags, listening state, live `interimTranscript`, hints/errors, and handlers.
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

  const isSupported = Boolean(getConstructor());
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [languageFallbackHint, setLanguageFallbackHint] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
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

  const stopListening = useCallback(() => {
    wantListeningRef.current = false;
    clearRestartTimer();
    setIsListening(false);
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
  }, []);

  const triggerLanguageFallback = useCallback((failedLang: string) => {
    const langMeta = SPEECH_LANGUAGES.find((entry) => entry.code === failedLang);
    const label = langMeta ? langMeta.label : failedLang;
    setLanguageFallbackHint(
      `${label} voice recognition is not supported by this browser; switched back to English (${DEFAULT_SPEECH_LANGUAGE}).`
    );
    languageRef.current = DEFAULT_SPEECH_LANGUAGE;
    onLanguageFallbackRef.current?.(DEFAULT_SPEECH_LANGUAGE);
  }, []);

  const startRecognitionInstance = useCallback(() => {
    const Ctor = getConstructor();
    if (!Ctor) {
      setSpeechError('Voice input is not supported in this browser.');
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
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setPermissionDenied(true);
        setSpeechError(
          'Microphone permission was denied. Enable mic access in your browser settings or type your list below.'
        );
        wantListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        return;
      }

      if (event.error === 'language-not-supported' && activeLang !== DEFAULT_SPEECH_LANGUAGE) {
        triggerLanguageFallback(activeLang);
        // Keep wantListeningRef=true so onend immediately restarts using DEFAULT_SPEECH_LANGUAGE.
        return;
      }

      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }

      if (event.error === 'audio-capture') {
        setSpeechError('No working microphone was detected.');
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
  }, [triggerLanguageFallback]);

  const startListening = useCallback(() => {
    if (!isSupported || permissionDenied) return;
    setSpeechError(null);
    setLanguageFallbackHint(null);
    wantListeningRef.current = true;
    setIsListening(true);
    startRecognitionInstance();
  }, [isSupported, permissionDenied, startRecognitionInstance]);

  // If the user switches language mid-session while listening, cleanly cycle recognition.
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
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore unmount abort errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    interimTranscript,
    permissionDenied,
    speechError,
    languageFallbackHint,
    clearLanguageFallbackHint: () => setLanguageFallbackHint(null),
    startListening,
    stopListening,
  };
}
