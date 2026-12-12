/**
 * RFC 4648 §6 Base32 codec, written from scratch.
 *
 * Decoding is *lenient about presentation* (lower-case, embedded whitespace,
 * missing `=` padding — all common in TOTP secrets copied from websites) but
 * *strict about content*: unknown characters, data after padding, wrong padding
 * length and impossible input lengths are rejected rather than silently
 * truncated, so a mistyped secret fails loudly instead of yielding wrong codes.
 */
import { Base32Error } from './errors';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PAD_CODE = 0x3d; // '='

/** ASCII code -> 5-bit value, or -1. Accepts both cases. */
const DECODE_TABLE: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) {
    table[ALPHABET.charCodeAt(i)] = i;
    table[ALPHABET.toLowerCase().charCodeAt(i)] = i;
  }
  return table;
})();

/**
 * Number of trailing `=` required for a given count of data characters mod 8
 * (RFC 4648 §6: final quantum of 8, 16, 24 or 32 bits). `undefined` = the data
 * length itself is impossible (1, 3 or 6 leftover characters).
 */
const PADDING_FOR_REMAINDER: Readonly<Record<number, number | undefined>> = {
  0: 0,
  2: 6,
  4: 4,
  5: 3,
  7: 1,
};

/** RFC 4226 R6: shared secret MUST be at least 128 bits. */
export const MIN_RECOMMENDED_SECRET_BYTES = 16;

function isWhitespace(code: number): boolean {
  // space, \t, \n, \v, \f, \r, NBSP
  return code === 0x20 || (code >= 0x09 && code <= 0x0d) || code === 0xa0;
}

/**
 * Strip whitespace, upper-case and drop padding, validating as we go.
 * Returns the canonical (unpadded, upper-case) Base32 string.
 *
 * @throws {Base32Error}
 */
export function normalizeBase32(input: string): string {
  let out = '';
  let padCount = 0;
  let firstPadPosition = -1;

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (isWhitespace(code)) continue;

    if (code === PAD_CODE) {
      if (padCount === 0) firstPadPosition = i;
      padCount++;
      continue;
    }

    if (padCount > 0) {
      throw new Base32Error('INVALID_PADDING', `Unexpected data after padding at position ${i}.`, i);
    }

    const value = code < 128 ? DECODE_TABLE[code] : -1;
    if (value === undefined || value < 0) {
      throw new Base32Error(
        'INVALID_CHARACTER',
        `Invalid Base32 character at position ${i}. Only A–Z and 2–7 are allowed.`,
        i,
      );
    }
    out += ALPHABET.charAt(value);
  }

  if (out.length === 0) {
    throw new Base32Error('EMPTY', 'Secret is empty.');
  }

  const expectedPadding = PADDING_FOR_REMAINDER[out.length % 8];
  if (expectedPadding === undefined) {
    throw new Base32Error(
      'INVALID_LENGTH',
      `Invalid Base32 length (${out.length} characters). The secret is probably truncated or has a typo.`,
    );
  }

  // Padding is optional, but if present it must be exactly right.
  if (padCount > 0 && padCount !== expectedPadding) {
    throw new Base32Error(
      'INVALID_PADDING',
      `Incorrect Base32 padding: expected ${expectedPadding} "=" but found ${padCount}.`,
      firstPadPosition,
    );
  }

  return out;
}

/**
 * Decode RFC 4648 Base32 into bytes.
 *
 * @throws {Base32Error}
 */
export function decodeBase32(input: string): Uint8Array {
  const data = normalizeBase32(input);
  const out = new Uint8Array(Math.floor((data.length * 5) / 8));

  let buffer = 0;
  let bits = 0;
  let index = 0;

  for (let i = 0; i < data.length; i++) {
    // `data` is canonical, so every lookup is a valid 0..31 value.
    buffer = (buffer << 5) | (DECODE_TABLE[data.charCodeAt(i)] as number);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (buffer >>> bits) & 0xff;
    }
    // Keep only the unconsumed bits so `buffer` never grows past 12 bits.
    buffer &= (1 << bits) - 1;
  }
  // Any remaining (< 5) bits are the zero-fill of the final quantum. RFC 4648
  // says decoders MAY reject non-zero fill; real-world issuers occasionally emit
  // it, so — like every mainstream authenticator — we accept and ignore it.
  return out;
}

export interface EncodeBase32Options {
  /** Emit `=` padding to a multiple of 8 characters. Default `false` (the otpauth convention). */
  padding?: boolean;
}

/** Encode bytes as upper-case RFC 4648 Base32. */
export function encodeBase32(bytes: Uint8Array, options: EncodeBase32Options = {}): string {
  let out = '';
  let buffer = 0;
  let bits = 0;

  for (let i = 0; i < bytes.length; i++) {
    buffer = (buffer << 8) | (bytes[i] as number);
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET.charAt((buffer >>> bits) & 0x1f);
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) {
    out += ALPHABET.charAt((buffer << (5 - bits)) & 0x1f);
  }

  if (options.padding === true) {
    while (out.length % 8 !== 0) out += '=';
  }
  return out;
}

export type SecretValidation =
  | {
      valid: true;
      /** Canonical Base32 to persist. */
      normalized: string;
      byteLength: number;
      /** `true` when shorter than the RFC 4226 minimum of 128 bits (still usable, but flag it). */
      weak: boolean;
    }
  | { valid: false; error: Base32Error };

/**
 * Non-throwing validation for real-time form feedback (Manual Entry screen).
 */
export function validateBase32Secret(input: string): SecretValidation {
  try {
    const normalized = normalizeBase32(input);
    const byteLength = Math.floor((normalized.length * 5) / 8);
    return {
      valid: true,
      normalized,
      byteLength,
      weak: byteLength < MIN_RECOMMENDED_SECRET_BYTES,
    };
  } catch (error) {
    if (error instanceof Base32Error) return { valid: false, error };
    throw error;
  }
}
