/**
 * Turn raw QR payloads into user-facing outcomes, and de-bounce the camera
 * (it reports the same code many times per second).
 */
import { parseOtpauthUri, type OtpauthError } from '@/core/crypto/otpauthParser';

import type { PendingDraft } from '../vault/vaultStore';

export type ScanOutcome =
  | { kind: 'account'; draft: PendingDraft }
  /** Google Authenticator "Transfer accounts" export (protobuf); not supported yet. */
  | { kind: 'migration-unsupported' }
  /** A QR code that isn't a 2FA code at all (website link, Wi-Fi, …). */
  | { kind: 'not-otp' }
  | { kind: 'invalid'; error: OtpauthError };

export function interpretScan(data: string): ScanOutcome {
  const trimmed = data.trim();
  const lower = trimmed.slice(0, 24).toLowerCase();
  if (lower.startsWith('otpauth-migration://')) return { kind: 'migration-unsupported' };
  if (!lower.startsWith('otpauth://')) return { kind: 'not-otp' };

  const result = parseOtpauthUri(trimmed);
  return result.ok
    ? { kind: 'account', draft: { params: result.account, warnings: result.warnings } }
    : { kind: 'invalid', error: result.error };
}

/**
 * Accepts a payload once, then ignores it (and everything else) while the
 * previous one is being handled, and ignores the *same* payload for
 * `repeatCooldownMs` afterwards so an error toast doesn't re-fire every frame.
 */
export class ScanDebouncer {
  private busy = false;
  private last: { data: string; at: number } | null = null;

  constructor(private readonly repeatCooldownMs = 2_500) {}

  accept(data: string, now: number): boolean {
    if (this.busy) return false;
    if (this.last !== null && this.last.data === data && now - this.last.at < this.repeatCooldownMs) return false;
    this.busy = true;
    this.last = { data, at: now };
    return true;
  }

  /** Call when the UI is ready for the next scan. */
  release(now: number): void {
    this.busy = false;
    if (this.last !== null) this.last.at = now;
  }
}
