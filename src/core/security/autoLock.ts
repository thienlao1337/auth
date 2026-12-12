/**
 * Auto-lock policy (pure). The React hook in `useAutoLock.ts` feeds it
 * AppState transitions; this file decides.
 *
 * Only `background` counts as leaving the app. `inactive` is also emitted for
 * Control Center, incoming-call banners and — crucially — the system
 * biometric prompt itself; locking on it would make unlocking impossible.
 */
export const AUTO_LOCK_TIMEOUTS = ['immediate', '30s', '1m', '5m'] as const;
export type AutoLockTimeout = (typeof AUTO_LOCK_TIMEOUTS)[number];
export const DEFAULT_AUTO_LOCK: AutoLockTimeout = '30s';

export const AUTO_LOCK_MS: Readonly<Record<AutoLockTimeout, number>> = {
  immediate: 0,
  '30s': 30_000,
  '1m': 60_000,
  '5m': 300_000,
};

/**
 * System sheets (camera permission, share sheet, document picker) briefly
 * background the app on Android. A suspension lets them through, but only
 * for this long — leaving the app from inside a share sheet still locks.
 */
export const MAX_SUSPENSION_MS = 120_000;

export function isAutoLockTimeout(value: unknown): value is AutoLockTimeout {
  return typeof value === 'string' && (AUTO_LOCK_TIMEOUTS as readonly string[]).includes(value);
}

export interface ResumeContext {
  /** When the app went to background (ms). */
  backgroundedAt: number;
  /** When it became active again (ms). */
  resumedAt: number;
  timeout: AutoLockTimeout;
  /** A system sheet we opened was in front of us. */
  suspended: boolean;
}

export function shouldLockOnResume(ctx: ResumeContext): boolean {
  const away = ctx.resumedAt - ctx.backgroundedAt;
  // Clock went backwards (user changed time): fail closed.
  if (!Number.isFinite(away) || away < 0) return true;
  if (ctx.suspended && away <= MAX_SUSPENSION_MS) return false;
  return away >= AUTO_LOCK_MS[ctx.timeout];
}

/** "Immediate" also locks on the way *out*, so nothing unlocked survives in memory while backgrounded. */
export function shouldLockOnBackground(timeout: AutoLockTimeout, suspended: boolean): boolean {
  return timeout === 'immediate' && !suspended;
}
