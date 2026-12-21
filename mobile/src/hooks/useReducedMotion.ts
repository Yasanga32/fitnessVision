import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * React hook reading the OS-level Reduce Motion accessibility preference
 * (STEP 7.10, Section 13). Falls back to `false` safely in non-native tests.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (mounted) setReduced(Boolean(enabled));
        })
        .catch(() => {
          // Ignore accessibility query failures on unsupported platforms.
        });
    }

    const subscription =
      typeof AccessibilityInfo?.addEventListener === 'function'
        ? AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
            if (mounted) setReduced(Boolean(enabled));
          })
        : null;

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  return reduced;
}
