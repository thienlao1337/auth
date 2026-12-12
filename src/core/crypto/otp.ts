/**
 * Account-level facade: turns persisted `OtpAccountParams` into a code.
 * This is the only OTP entry point the feature/UI layers should need.
 */
import { decodeBase32 } from './base32';
import { generateHotp } from './hotp';
import { generateTotp } from './totp';
import type { OtpAccountParams } from './types';

/**
 * Generate the current code for an account.
 *
 * - TOTP: uses `timestampMs` (pass `Date.now()`).
 * - HOTP: uses the account's stored counter; `timestampMs` is ignored. The
 *   caller is responsible for persisting `counter + 1` after the code is used.
 *
 * The decoded key lives only for the duration of this call and is zeroed after.
 */
export function generateCode(account: OtpAccountParams, timestampMs: number): string {
  const key = decodeBase32(account.secret);
  try {
    if (account.type === 'totp') {
      return generateTotp(key, timestampMs, {
        algorithm: account.algorithm,
        digits: account.digits,
        period: account.period,
      });
    }
    return generateHotp(key, account.counter, {
      algorithm: account.algorithm,
      digits: account.digits,
    });
  } finally {
    key.fill(0);
  }
}

/** "123456" -> "123 456", "12345678" -> "1234 5678". Display-only. */
export function formatCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
}
