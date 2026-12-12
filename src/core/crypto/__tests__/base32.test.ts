import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

import { decodeBase32, encodeBase32, normalizeBase32, validateBase32Secret } from '../base32';
import { Base32Error } from '../errors';

/** RFC 4648 §10 test vectors. */
const RFC4648_VECTORS: readonly (readonly [string, string])[] = [
  ['f', 'MY======'],
  ['fo', 'MZXQ===='],
  ['foo', 'MZXW6==='],
  ['foob', 'MZXW6YQ='],
  ['fooba', 'MZXW6YTB'],
  ['foobar', 'MZXW6YTBOI======'],
];

function expectBase32Error(fn: () => unknown, code: Base32Error['code'], position?: number) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(Base32Error);
    const e = error as Base32Error;
    expect(e.code).toBe(code);
    if (position !== undefined) expect(e.position).toBe(position);
    return;
  }
  throw new Error(`Expected Base32Error(${code})`);
}

describe('Base32 — RFC 4648 §10 vectors', () => {
  it.each(RFC4648_VECTORS)('encode(%j) = %s', (plain, encoded) => {
    expect(encodeBase32(utf8ToBytes(plain), { padding: true })).toBe(encoded);
    expect(encodeBase32(utf8ToBytes(plain))).toBe(encoded.replace(/=+$/, ''));
  });

  it.each(RFC4648_VECTORS)('decode(%j) from %s (padded and unpadded)', (plain, encoded) => {
    const expected = bytesToHex(utf8ToBytes(plain));
    expect(bytesToHex(decodeBase32(encoded))).toBe(expected);
    expect(bytesToHex(decodeBase32(encoded.replace(/=+$/, '')))).toBe(expected);
  });

  it('encodes the empty string as empty', () => {
    expect(encodeBase32(new Uint8Array(0))).toBe('');
  });
});

describe('Base32 — lenient presentation', () => {
  const canonical = 'JBSWY3DPEHPK3PXP';

  it.each([
    ['lower-case', 'jbswy3dpehpk3pxp'],
    ['mixed case', 'JbSwY3dPeHpK3pXp'],
    ['grouped with spaces', 'JBSW Y3DP EHPK 3PXP'],
    ['tabs/newlines/NBSP', '\tJBSW\nY3DP EHPK\r\n3PXP  '],
  ])('accepts %s', (_label, input) => {
    expect(normalizeBase32(input)).toBe(canonical);
    expect(decodeBase32(input)).toEqual(decodeBase32(canonical));
  });

  it('accepts missing padding on secrets that are not a multiple of 8', () => {
    // 26 chars = 16 bytes; canonical padded form has 6 "=".
    const padded = 'GEZDGNBVGY3TQOJQGEZDGNBVGE======';
    expect(decodeBase32(padded)).toEqual(decodeBase32(padded.replace(/=/g, '')));
  });

  it('ignores non-zero trailing fill bits (common in the wild)', () => {
    // "MZ" (fill 00) and "M3" (fill non-zero) both decode to "f".
    expect(decodeBase32('MZ')).toEqual(decodeBase32('M3'));
  });
});

describe('Base32 — strict content validation', () => {
  it('rejects empty and whitespace-only input', () => {
    expectBase32Error(() => decodeBase32(''), 'EMPTY');
    expectBase32Error(() => decodeBase32('   \n'), 'EMPTY');
    expectBase32Error(() => decodeBase32('===='), 'EMPTY');
  });

  it.each([
    ['digit 0', 'JBSW0DPE', 4],
    ['digit 1', 'JBSW1DPE', 4],
    ['digit 8', 'JBSWY8PE', 5],
    ['hyphen', 'JBSW-Y3DP', 4],
    ['non-ASCII', 'JBSWÄ3DP', 4],
    ['emoji', '🔑JBSWY3DP', 0],
  ])('rejects %s and reports its position', (_label, input, position) => {
    expectBase32Error(() => decodeBase32(input), 'INVALID_CHARACTER', position);
  });

  it('reports positions relative to the original (un-normalized) input', () => {
    expectBase32Error(() => decodeBase32('JB SW 1'), 'INVALID_CHARACTER', 6);
  });

  it('never leaks secret characters in error messages', () => {
    const result = validateBase32Secret('JBSWY3DP!SECRET');
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error.message).not.toContain('!');
  });

  it.each(['A', 'ABC', 'ABCDEF', 'ABCDEFGHI'])('rejects impossible length %s (1/3/6 leftover chars)', (input) => {
    expectBase32Error(() => decodeBase32(input), 'INVALID_LENGTH');
  });

  it('rejects data after padding', () => {
    expectBase32Error(() => decodeBase32('MZXQ==MZ'), 'INVALID_PADDING', 6);
  });

  it('rejects wrong padding length when padding is present', () => {
    expectBase32Error(() => decodeBase32('MZXQ==='), 'INVALID_PADDING', 4);
    expectBase32Error(() => decodeBase32('MZXQ====='), 'INVALID_PADDING');
    expectBase32Error(() => decodeBase32('MZXW6YTB='), 'INVALID_PADDING');
  });
});

describe('Base32 — round-trip property', () => {
  it('decode(encode(x)) === x for random byte lengths 0..64', () => {
    for (let len = 1; len <= 64; len++) {
      const bytes = crypto.getRandomValues(new Uint8Array(len));
      expect(decodeBase32(encodeBase32(bytes))).toEqual(bytes);
      expect(decodeBase32(encodeBase32(bytes, { padding: true }))).toEqual(bytes);
    }
  });
});

describe('validateBase32Secret — real-time form feedback', () => {
  it('returns the canonical secret and its strength', () => {
    expect(validateBase32Secret('jbsw y3dp ehpk 3pxp')).toEqual({
      valid: true,
      normalized: 'JBSWY3DPEHPK3PXP',
      byteLength: 10,
      weak: true, // 80 bits < RFC 4226 minimum of 128
    });
    const strong = validateBase32Secret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(strong.valid && strong.byteLength === 20 && !strong.weak).toBe(true);
  });

  it('returns a typed error instead of throwing', () => {
    const result = validateBase32Secret('NOT-BASE32');
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error.code).toBe('INVALID_CHARACTER');
  });
});
