/**
 * Pure helpers for the vault list: search, ordering and countdown styling.
 */
import type { VaultAccount } from '@/core/storage/vaultSchema';

/** Case- and accent-insensitive: "proton" matches "Prötön", "ÄWS" matches "aws". */
export function normalizeForSearch(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** All whitespace-separated terms must match issuer or account name. */
export function filterAccounts(accounts: readonly VaultAccount[], query: string): VaultAccount[] {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...accounts];
  return accounts.filter((a) => {
    const haystack = normalizeForSearch(`${a.issuer} ${a.accountName}`);
    return terms.every((t) => haystack.includes(t));
  });
}

/** Alphabetical by issuer, then account; stable for equal labels (creation order). */
export function sortAccounts(accounts: readonly VaultAccount[]): VaultAccount[] {
  const key = (a: VaultAccount) => normalizeForSearch(a.issuer !== '' ? a.issuer : a.accountName);
  return [...accounts].sort(
    (a, b) =>
      key(a).localeCompare(key(b)) ||
      normalizeForSearch(a.accountName).localeCompare(normalizeForSearch(b.accountName)) ||
      a.createdAt - b.createdAt,
  );
}

export type CountdownTone = 'normal' | 'warning' | 'critical';

/** Final 5 s: amber; final 2 s: red. */
export function countdownTone(secondsRemaining: number): CountdownTone {
  if (secondsRemaining <= 2) return 'critical';
  if (secondsRemaining <= 5) return 'warning';
  return 'normal';
}

/** Seconds-remaining value at which the single "about to rotate" haptic fires. */
export const HAPTIC_WARNING_SECOND = 5;

/** Distinct TOTP periods in the vault (rings with equal periods share a clock). */
export function totpPeriods(accounts: readonly VaultAccount[]): number[] {
  return [...new Set(accounts.flatMap((a) => (a.type === 'totp' ? [a.period] : [])))].sort((a, b) => a - b);
}

/**
 * Keys of countdown windows that are in their "about to rotate" phase at
 * `now` (5 or 4 seconds left — tolerating one skipped 1 s tick). The caller
 * pulses once per new key, so each window produces at most one pulse no
 * matter how many accounts share the period.
 */
export function windowsEnteringWarning(periods: readonly number[], now: number): string[] {
  return periods.flatMap((period) => {
    const periodMs = period * 1000;
    const remaining = Math.ceil((periodMs - (now % periodMs)) / 1000);
    return remaining <= HAPTIC_WARNING_SECOND && remaining >= HAPTIC_WARNING_SECOND - 1
      ? [`${period}:${Math.floor(now / periodMs)}`]
      : [];
  });
}
