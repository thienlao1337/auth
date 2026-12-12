/**
 * HOTP — RFC 4226, implemented from the spec.
 *
 *   HOTP(K, C) = Truncate(HMAC-H(K, C)) mod 10^Digit
 *
 * Only the HMAC primitive comes from `@noble/hashes` (audited, constant-time
 * where it matters); counter encoding, dynamic truncation and digit reduction
 * are implemented here.
 */
import { hmac } from '@noble/hashes/hmac.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import type { CHash } from '@noble/hashes/utils.js';

import { OtpError } from './errors';
import {
  DEFAULT_ALGORITHM,
  DEFAULT_DIGITS,
  isHashAlgorithm,
  isOtpDigits,
  type HashAlgorithm,
  type OtpDigits,
} from './types';

const HASHES: Readonly<Record<HashAlgorithm, CHash>> = {
  SHA1: sha1,
  SHA256: sha256,
  SHA512: sha512,
};

const POW10: Readonly<Record<OtpDigits, number>> = {
  6: 1_000_000,
  8: 100_000_000,
};

const TWO_POW_32 = 0x1_0000_0000;

export interface HotpOptions {
  algorithm?: HashAlgorithm;
  digits?: OtpDigits;
}

/**
 * RFC 4226 §5.2: the counter is an 8-byte big-endian unsigned integer.
 * JS numbers are exact up to 2^53, which is plenty (TOTP reaches ~2^26 by year 2^31).
 */
export function encodeCounter(counter: number): Uint8Array {
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new OtpError('INVALID_COUNTER', 'Counter must be a non-negative safe integer.');
  }
  const bytes = new Uint8Array(8);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, Math.floor(counter / TWO_POW_32), false);
  view.setUint32(4, counter >>> 0, false);
  return bytes;
}

/**
 * RFC 4226 §5.3 Dynamic Truncation (DT): take the low 4 bits of the last byte
 * as an offset and read a 31-bit big-endian integer from there. Works for any
 * HMAC output length ≥ 20 (SHA-1/256/512), as generalised by RFC 6238.
 */
export function dynamicTruncate(hmacResult: Uint8Array): number {
  if (hmacResult.length < 20) {
    throw new RangeError('HMAC output too short for dynamic truncation.');
  }
  const offset = (hmacResult[hmacResult.length - 1] as number) & 0x0f;
  return (
    (((hmacResult[offset] as number) & 0x7f) << 24) |
    (((hmacResult[offset + 1] as number) & 0xff) << 16) |
    (((hmacResult[offset + 2] as number) & 0xff) << 8) |
    ((hmacResult[offset + 3] as number) & 0xff)
  );
}

/**
 * Generate an HOTP value as a zero-padded decimal string.
 *
 * Inputs are re-validated at runtime because accounts can arrive from
 * untrusted sources (QR codes, imported backups) where TypeScript types
 * offer no guarantee.
 *
 * @throws {OtpError}
 */
export function generateHotp(secret: Uint8Array, counter: number, options: HotpOptions = {}): string {
  const algorithm = options.algorithm ?? DEFAULT_ALGORITHM;
  const digits = options.digits ?? DEFAULT_DIGITS;

  if (secret.length === 0) {
    throw new OtpError('EMPTY_SECRET', 'Secret must not be empty.');
  }
  if (!isHashAlgorithm(algorithm)) {
    throw new OtpError('INVALID_ALGORITHM', 'Unsupported HMAC algorithm.');
  }
  if (!isOtpDigits(digits)) {
    throw new OtpError('INVALID_DIGITS', 'Digits must be 6 or 8.');
  }

  const message = encodeCounter(counter);
  const mac = hmac(HASHES[algorithm], secret, message);
  const binary = dynamicTruncate(mac);

  // Best-effort hygiene: don't leave the full MAC lying around in the heap.
  mac.fill(0);
  message.fill(0);

  return (binary % POW10[digits]).toString().padStart(digits, '0');
}
