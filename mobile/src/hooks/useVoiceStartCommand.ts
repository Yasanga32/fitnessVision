import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionModuleLike {
  requestPermissionsAsync: () => Promise<{ granted: boolean }>;
  start: (options: {
    lang?: string;
    interimResults?: boolean;
    continuous?: boolean;
  }) => void;
  stop: () => void;
  abort: () => void;
  addListener?: (
    eventName: string,
    listener: (event: any) => void,
  ) => { remove: () => void };
}

function tryLoadSpeechRecognitionModule(): SpeechRecognitionModuleLike | null {
  try {
    // Check safely via requireOptionalNativeModule first so older dev APKs
    // (built before expo-speech-recognition was installed) NEVER throw a RedBox.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const expoCore = require('expo') as {
      requireOptionalNativeModule?: (
        name: string,
      ) => SpeechRecognitionModuleLike | null;
    };
    if (typeof expoCore?.requireOptionalNativeModule === 'function') {
      const nativeMod = expoCore.requireOptionalNativeModule(
        'ExpoSpeechRecognition',
      );
      if (nativeMod) {
        return nativeMod;
      }
    }
    return null;
  } catch {
    return null;
  }
}

const START_COMMAND_REGEX = /\b(start|begin|go|ready|let'?s go)\b/i;

export interface UseVoiceStartCommandOptions {
  /** True when waiting for user to tap or say Start on AI Trainer. */
  shouldListen: boolean;
  /** Initial delay before opening microphone so TTS prompt does not self-trigger. */
  startDelayMs?: number;
  onStartCommand: () => void;
}

export interface UseVoiceStartCommandResult {
  isSupported: boolean;
  isListening: boolean;
  permissionDenied: boolean;
  lastHeardTranscript: string | null;
}

/**
 * Listens for spoken "start" / "begin" / "go" / "ready" commands in AI Trainer.
 * Auto-restarts cleanly after Android SpeechRecognizer timeouts (`end`,
 * `no-speech`, `speech-timeout`) while `shouldListen` remains true.
 */
export function useVoiceStartCommand(
  options: UseVoiceStartCommandOptions,
): UseVoiceStartCommandResult {
  const { shouldListen, startDelayMs = 1500, onStartCommand } = options;
  const moduleRef = useRef<SpeechRecognitionModuleLike | null>(
    tryLoadSpeechRecognitionModule(),
  );
  const onStartRef = useRef(onStartCommand);
  onStartRef.current = onStartCommand;

  const [isListening, setIsListening] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [lastHeardTranscript, setLastHeardTranscript] = useState<string | null>(
    null,
  );
  const hasTriggeredRef = useRef(false);

  const stopSafely = useCallback(() => {
    try {
      moduleRef.current?.stop();
    } catch {
      // Ignore stop errors if already idle
    }
    setIsListening(false);
  }, []);

  useEffect(() => {
    const mod = moduleRef.current;
    if (!mod || !shouldListen) {
      hasTriggeredRef.current = false;
      stopSafely();
      return undefined;
    }

    let cancelled = false;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let resultSub: { remove: () => void } | null = null;
    let endSub: { remove: () => void } | null = null;
    let errorSub: { remove: () => void } | null = null;

    const startRecognizer = () => {
      if (cancelled || hasTriggeredRef.current) return;
      try {
        mod.start({
          lang: 'en-US',
          interimResults: true,
          continuous: true,
        });
        setIsListening(true);
      } catch {
        setIsListening(false);
      }
    };

    const scheduleRestart = (delayMs: number) => {
      if (cancelled || hasTriggeredRef.current) return;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        restartTimer = null;
        startRecognizer();
      }, delayMs);
    };

    const initTimer = setTimeout(async () => {
      if (cancelled) return;
      try {
        const perm = await mod.requestPermissionsAsync();
        if (cancelled) return;
        if (!perm?.granted) {
          setPermissionDenied(true);
          return;
        }
        setPermissionDenied(false);

        if (typeof mod.addListener === 'function') {
          resultSub = mod.addListener('result', (ev: any) => {
            if (cancelled || hasTriggeredRef.current) return;
            const results = Array.isArray(ev?.results) ? ev.results : [];
            for (const item of results) {
              const transcript =
                typeof item?.transcript === 'string' ? item.transcript.trim() : '';
              if (transcript) {
                setLastHeardTranscript(transcript);
              }
              if (START_COMMAND_REGEX.test(transcript)) {
                hasTriggeredRef.current = true;
                stopSafely();
                onStartRef.current();
                break;
              }
            }
          });

          endSub = mod.addListener('end', () => {
            if (cancelled || hasTriggeredRef.current) return;
            setIsListening(false);
            // Android stops SpeechRecognizer after silence; automatically resume
            scheduleRestart(700);
          });

          errorSub = mod.addListener('error', (ev: any) => {
            if (cancelled || hasTriggeredRef.current) return;
            setIsListening(false);
            const code = typeof ev?.error === 'string' ? ev.error : '';
            if (code === 'not-allowed' || code === 'service-not-allowed') {
              setPermissionDenied(true);
              return;
            }
            // Recover from no-speech / speech-timeout / network hiccups
            scheduleRestart(1200);
          });
        }

        startRecognizer();
      } catch {
        if (!cancelled) {
          setIsListening(false);
        }
      }
    }, startDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      if (restartTimer) clearTimeout(restartTimer);
      resultSub?.remove?.();
      endSub?.remove?.();
      errorSub?.remove?.();
      stopSafely();
    };
  }, [shouldListen, startDelayMs, stopSafely]);

  return {
    isSupported: moduleRef.current !== null,
    isListening,
    permissionDenied,
    lastHeardTranscript,
  };
}
