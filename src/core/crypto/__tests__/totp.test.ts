import { utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

import { decodeBase32, encodeBase32 } from '../base32';
import { OtpError } from '../errors';
import { generateTotp, getTotpCounter, getTotpWindow } from '../totp';
import type { HashAlgorithm } from '../types';

/**
 * RFC 6238 Appendix B. Note the seeds differ per algorithm: the reference
 * implementation uses a key as long as the hash output (20/32/64 bytes).
 */
const SEEDS: Record<HashAlgorithm, Uint8Array> = {
  SHA1: utf8ToBytes('12345678901234567890'),
  SHA256: utf8ToBytes('12345678901234567890123456789012'),
  SHA512: utf8ToBytes('1234567890123456789012345678901234567890123456789012345678901234'),
};

// [unix seconds, T (hex, from the RFC table), SHA1, SHA256, SHA512]
const RFC6238_VECTORS: readonly (readonly [number, string, string, string, string])[] = [
  [59, '0000000000000001', '94287082', '46119246', '90693936'],
  [1111111109, '00000000023523EC', '07081804', '68084774', '25091201'],
  [1111111111, '00000000023523ED', '14050471', '67062674', '99943326'],
  [1234567890, '000000000273EF07', '89005924', '91819424', '93441116'],
  [2000000000, '0000000003F940AA', '69279037', '90698825', '38618901'],
  [20000000000, '0000000027BC86AA', '65353130', '77737706', '47863826'],
];

const CASES = RFC6238_VECTORS.flatMap(([time, counterHex, sha1, sha256, sha512]) => [
  { time, counterHex, algorithm: 'SHA1' as const, expected: sha1 },
  { time, counterHex, algorithm: 'SHA256' as const, expected: sha256 },
  { time, counterHex, algorithm: 'SHA512' as const, expected: sha512 },
]);

describe('TOTP — RFC 6238 Appendix B test vectors', () => {
  it.each(CASES)('T=$time s, $algorithm → $expected', ({ time, algorithm, expected }) => {
    expect(generateTotp(SEEDS[algorithm], time * 1000, { algorithm, digits: 8, period: 30 })).toBe(expected);
  });

  it.each(RFC6238_VECTORS)('T=%i s maps to counter 0x%s', (time, counterHex) => {
    expect(getTotpCounter(time * 1000, 30)).toBe(Number.parseInt(counterHex, 16));
  });

  it('6-digit codes are the last 6 digits of the 8-digit value', () => {
    for (const { time, algorithm, expected } of CASES) {
      expect(generateTotp(SEEDS[algorithm], time * 1000, { algorithm, digits: 6 })).toBe(expected.slice(2));
    }
  });

  it('works end-to-end from a Base32 secret (how real accounts are stored)', () => {
    const base32 = encodeBase32(SEEDS.SHA1);
    expect(base32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(generateTotp(decodeBase32(base32), 59_000, { digits: 8 })).toBe('94287082');
  });

  it('defaults to SHA1 / 6 digits / 30 s', () => {
    expect(generateTotp(SEEDS.SHA1, 1111111109_000)).toBe('081804');
  });
});

describe('TOTP — time-step behaviour', () => {
  const key = SEEDS.SHA1;

  it('codes are stable within a step and change exactly at the boundary', () => {
    const a = generateTotp(key, 30_000);
    expect(generateTotp(key, 59_999)).toBe(a);
    expect(generateTotp(key, 60_000)).not.toBe(a);
  });

  it('ignores sub-second precision (RFC uses floor(unix seconds))', () => {
    expect(generateTotp(key, 59_000)).toBe(generateTotp(key, 59_999));
  });

  it('supports custom periods', () => {
    // With a 60 s step, T=59 s is still counter 0; with 30 s it is counter 1.
    expect(getTotpCounter(59_000, 60)).toBe(0);
    expect(generateTotp(key, 59_000, { period: 60 })).toBe(generateTotp(key, 0, { period: 30 }));
  });

  it('supports a non-zero T0', () => {
    expect(getTotpCounter(100_000, 30, 40)).toBe(2);
    expect(() => getTotpCounter(10_000, 30, 40)).toThrow(OtpError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])('rejects timestamp %s', (ts) => {
    expect(() => generateTotp(key, ts)).toThrowError(expect.objectContaining({ code: 'INVALID_TIMESTAMP' }));
  });

  it.each([0, -30, 1.5, 301])('rejects period %s', (period) => {
    expect(() => generateTotp(key, 0, { period })).toThrowError(expect.objectContaining({ code: 'INVALID_PERIOD' }));
  });
});

describe('getTotpWindow — clock-synced countdown maths', () => {
  it('describes the current step from the wall clock', () => {
    const w = getTotpWindow(59_250, 30);
    expect(w).toEqual({
      counter: 1,
      periodMs: 30_000,
      startMs: 30_000,
      endMs: 60_000,
      remainingMs: 750,
      secondsRemaining: 1,
      progress: 29_250 / 30_000,
    });
  });

  it('starts a fresh window exactly on the boundary', () => {
    const w = getTotpWindow(60_000, 30);
    expect(w.counter).toBe(2);
    expect(w.progress).toBe(0);
    expect(w.remainingMs).toBe(30_000);
    expect(w.secondsRemaining).toBe(30);
  });

  it('agrees with the counter used for code generation', () => {
    for (const ms of [0, 999, 29_999, 30_000, 1_700_000_123_456]) {
      expect(getTotpWindow(ms, 30).counter).toBe(getTotpCounter(ms, 30));
    }
  });

  it('progress is always within [0, 1)', () => {
    for (let ms = 1_700_000_000_000; ms < 1_700_000_000_000 + 60_000; ms += 777) {
      const { progress } = getTotpWindow(ms, 30);
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThan(1);
    }
  });
});
