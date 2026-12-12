/**
 * Non-secret app preferences. Stored separately from the vault because the
 * auto-lock timeout and theme must be readable before the vault is unlocked.
 * Values are validated on read; anything unexpected falls back to defaults.
 */
import { DEFAULT_AUTO_LOCK, isAutoLockTimeout, type AutoLockTimeout } from '../security/autoLock';

export const APPEARANCES = ['dark', 'light', 'system'] as const;
export type Appearance = (typeof APPEARANCES)[number];

export interface AppSettings {
  autoLock: AutoLockTimeout;
  /** Subtle pulse when codes enter their final 5 seconds, and on copy. */
  haptics: boolean;
  /** Dark-first: defaults to dark regardless of the system setting. */
  appearance: Appearance;
}

export const DEFAULT_SETTINGS: AppSettings = { autoLock: DEFAULT_AUTO_LOCK, haptics: true, appearance: 'dark' };

export interface SettingsPort {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
}

const isAppearance = (v: unknown): v is Appearance =>
  typeof v === 'string' && (APPEARANCES as readonly string[]).includes(v);

export function parseSettings(raw: string | null): AppSettings {
  if (raw === null) return DEFAULT_SETTINGS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
    const v = value as Record<string, unknown>;
    return {
      autoLock: isAutoLockTimeout(v.autoLock) ? v.autoLock : DEFAULT_SETTINGS.autoLock,
      haptics: typeof v.haptics === 'boolean' ? v.haptics : DEFAULT_SETTINGS.haptics,
      appearance: isAppearance(v.appearance) ? v.appearance : DEFAULT_SETTINGS.appearance,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function serializeSettings(s: AppSettings): string {
  return JSON.stringify({ autoLock: s.autoLock, haptics: s.haptics, appearance: s.appearance });
}
