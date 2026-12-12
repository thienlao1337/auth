/**
 * TOTP — RFC 6238, built on the HOTP core.
 *
 *   T   = floor((UnixSeconds - T0) / X)
 *   TOTP = HOTP(K, T)
 *
 * Everything is a pure function of an explicit `timestampMs` (usually
 * `Date.now()`), so the UI can render countdown rings from the wall clock
 * instead of accumulating drift with `setInterval` counters.
 */
import { OtpError } from './errors';
import { generateHotp, type HotpOptions } from './hotp';
import { DEFAULT_PERIOD, isValidPeriod, MAX_PERIOD, MIN_PERIOD } from './types';

export interface TotpOptions extends HotpOptions {
  /** Time step X in seconds. Default 30. */
  period?: number;
  /** Unix time (seconds) to start counting steps from. Default 0 (RFC 6238 T0). */
  t0?: number;
}

function assertPeriod(period: number): void {
  if (!isValidPeriod(period)) {
    throw new OtpError('INVALID_PERIOD', `Period must be an integer between ${MIN_PERIOD} and ${MAX_PERIOD} seconds.`);
  }
}

function assertTimestamp(timestampMs: number): void {
  if (!Number.isFinite(timestampMs) || timestampMs < 0) {
    throw new OtpError('INVALID_TIMESTAMP', 'Timestamp must be a finite, non-negative number.');
  }
}

/** RFC 6238 §4.2 time-step counter T for a wall-clock instant. */
export function getTotpCounter(timestampMs: number, period = DEFAULT_PERIOD, t0 = 0): number {
  assertTimestamp(timestampMs);
  assertPeriod(period);
  if (!Number.isSafeInteger(t0)) {
    throw new OtpError('INVALID_TIMESTAMP', 'T0 must be an integer number of seconds.');
  }
  const unixSeconds = Math.floor(timestampMs / 1000);
  const counter = Math.floor((unixSeconds - t0) / period);
  if (counter < 0) {
    throw new OtpError('INVALID_TIMESTAMP', 'Timestamp is before T0.');
  }
  return counter;
}

/**
 * Generate a TOTP code for `timestampMs`.
 *
 * @throws {OtpError}
 */
export function generateTotp(secret: Uint8Array, timestampMs: number, options: TotpOptions = {}): string {
  const counter = getTotpCounter(timestampMs, options.period ?? DEFAULT_PERIOD, options.t0 ?? 0);
  return generateHotp(secret, counter, options);
}

export interface TotpWindow {
  /** Current time-step counter T. */
  counter: number;
  periodMs: number;
  /** Wall-clock start / end (exclusive) of the current step, in ms. */
  startMs: number;
  endMs: number;
  /** Milliseconds until the code rotates (0 < remainingMs ≤ periodMs). */
  remainingMs: number;
  /** Whole seconds remaining, rounded up — what a countdown label should show. */
  secondsRemaining: number;
  /** Fraction of the step already elapsed, in [0, 1). Drives progress rings. */
  progress: number;
}

/**
 * Describe the step containing `timestampMs`, with millisecond precision, for
 * smooth clock-synced countdown animations. Assumes T0 = 0 (true for every
 * real-world `otpauth://` URI, which has no T0 parameter).
 */
export function getTotpWindow(timestampMs: number, period = DEFAULT_PERIOD): TotpWindow {
  assertTimestamp(timestampMs);
  assertPeriod(period);
  const periodMs = period * 1000;
  const counter = Math.floor(timestampMs / periodMs);
  const startMs = counter * periodMs;
  const endMs = startMs + periodMs;
  const remainingMs = endMs - timestampMs;
  return {
    counter,
    periodMs,
    startMs,
    endMs,
    remainingMs,
    secondsRemaining: Math.ceil(remainingMs / 1000),
    progress: (timestampMs - startMs) / periodMs,
  };
}
