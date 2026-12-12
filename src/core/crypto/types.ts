/**
 * Domain types for the OTP engine.
 *
 * This module (and everything in `src/core/crypto`) is deliberately free of any
 * React Native / Expo import so it can be unit-tested in plain Node and audited
 * in isolation from the UI.
 */

export const HASH_ALGORITHMS = ['SHA1', 'SHA256', 'SHA512'] as const;
export type HashAlgorithm = (typeof HASH_ALGORITHMS)[number];

export const OTP_DIGITS = [6, 8] as const;
export type OtpDigits = (typeof OTP_DIGITS)[number];

export type OtpType = 'totp' | 'hotp';

export const DEFAULT_ALGORITHM: HashAlgorithm = 'SHA1';
export const DEFAULT_DIGITS: OtpDigits = 6;
/** RFC 6238 §4.1 default time step (X) in seconds. */
export const DEFAULT_PERIOD = 30;

/** Accepted time-step bounds (seconds). Outside this range is almost certainly a malformed/malicious URI. */
export const MIN_PERIOD = 1;
export const MAX_PERIOD = 300;

interface OtpAccountParamsBase {
  /** Service name shown to the user, e.g. "GitHub". May be empty. */
  issuer: string;
  /** Account identifier, e.g. "alice@example.com". May be empty if issuer is set. */
  accountName: string;
  /** Canonical secret: upper-case RFC 4648 Base32, no whitespace, no padding. */
  secret: string;
  algorithm: HashAlgorithm;
  digits: OtpDigits;
}

export interface TotpAccountParams extends OtpAccountParamsBase {
  type: 'totp';
  /** Time step in seconds. */
  period: number;
}

export interface HotpAccountParams extends OtpAccountParamsBase {
  type: 'hotp';
  /** Moving factor for the next code to be generated. */
  counter: number;
}

/** Everything needed to generate codes for one account (no app metadata such as ids). */
export type OtpAccountParams = TotpAccountParams | HotpAccountParams;

export function isHashAlgorithm(value: unknown): value is HashAlgorithm {
  return typeof value === 'string' && (HASH_ALGORITHMS as readonly string[]).includes(value);
}

export function isOtpDigits(value: unknown): value is OtpDigits {
  return typeof value === 'number' && (OTP_DIGITS as readonly number[]).includes(value);
}

export function isValidPeriod(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= MIN_PERIOD && value <= MAX_PERIOD;
}
