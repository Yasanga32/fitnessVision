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
      requireOptionalNativeModule?: (name: string) => SpeechRecognitionModuleLike | null;
    };
    if (typeof expoCore?.requireOptionalNativeModule === 'function') {
      const nativeMod = expoCore.requireOptionalNativeModule('ExpoSpeechRecognition');
      if (!nativeMod) {
        return null;
      }
      return nativeMod;
    }
    return null;
  } catch {
    return null;
  }
}

const START_COMMAND_REGEX = /\b(start|begin|go)\b/i;

export interface UseVoiceStartCommandOptions {
  /** True when pose is clearly detected and waiting for user to tap/say Start. */
  shouldListen: boolean;
  /** Delay before opening microphone so TTS prompt does not self-trigger. */
  startDelayMs?: number;
  onStartCommand: () => void;
}

export interface UseVoiceStartCommandResult {
  isSupported: boolean;
  isListening: boolean;
  permissionDenied: boolean;
}

/**
 * Listens for the spoken "start" / "begin" / "go" command when the user's pose
 * is clearly detected in AI Trainer. Degrades cleanly when native
 * `expo-speech-recognition` is not yet compiled into the current dev build.
 */
export function useVoiceStartCommand(
  options: UseVoiceStartCommandOptions,
): UseVoiceStartCommandResult {
  const { shouldListen, startDelayMs = 2400, onStartCommand } = options;
  const moduleRef = useRef<SpeechRecognitionModuleLike | null>(
    tryLoadSpeechRecognitionModule(),
  );
  const onStartRef = useRef(onStartCommand);
  onStartRef.current = onStartCommand;

  const [isListening, setIsListening] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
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
    let resultSub: { remove: () => void } | null = null;
    let endSub: { remove: () => void } | null = null;
    let errorSub: { remove: () => void } | null = null;

    const timer = setTimeout(async () => {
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
                typeof item?.transcript === 'string' ? item.transcript : '';
              if (START_COMMAND_REGEX.test(transcript)) {
                hasTriggeredRef.current = true;
                stopSafely();
                onStartRef.current();
                break;
              }
            }
          });
          endSub = mod.addListener('end', () => {
            if (!cancelled) {
              setIsListening(false);
            }
          });
          errorSub = mod.addListener('error', () => {
            if (!cancelled) {
              setIsListening(false);
            }
          });
        }

        mod.start({
          lang: 'en-US',
          interimResults: true,
          continuous: true,
        });
        setIsListening(true);
      } catch {
        if (!cancelled) {
          setIsListening(false);
        }
      }
    }, startDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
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
  };
}
