/**
 * Wires AppState transitions to the pure auto-lock policy in `autoLock.ts`.
 * Uses getters, not captured values, so the listener never acts on stale state.
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { shouldLockOnBackground, shouldLockOnResume, type AutoLockTimeout } from './autoLock';

export interface AutoLockBindings {
  getTimeout(): AutoLockTimeout;
  isUnlocked(): boolean;
  isSuspended(): boolean;
  lock(): void;
  /** Runs on every return to foreground (e.g. clipboard expiry re-check). */
  onResume?(): void;
}

export function useAutoLock(bindings: AutoLockBindings): void {
  const ref = useRef(bindings);
  useEffect(() => {
    ref.current = bindings;
  });

  useEffect(() => {
    let backgroundedAt: number | null = null;
    let suspendedAtBackground = false;

    const sub = AppState.addEventListener('change', (next) => {
      const b = ref.current;
      if (next === 'background') {
        backgroundedAt = Date.now();
        suspendedAtBackground = b.isSuspended();
        if (b.isUnlocked() && shouldLockOnBackground(b.getTimeout(), suspendedAtBackground)) b.lock();
      } else if (next === 'active') {
        b.onResume?.();
        if (backgroundedAt !== null && b.isUnlocked()) {
          const lock = shouldLockOnResume({
            backgroundedAt,
            resumedAt: Date.now(),
            timeout: b.getTimeout(),
            suspended: suspendedAtBackground,
          });
          if (lock) b.lock();
        }
        backgroundedAt = null;
      }
    });
    return () => sub.remove();
  }, []);
}
