import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

import { dynamicTruncate, encodeCounter, generateHotp } from '../hotp';
import type { HashAlgorithm, OtpDigits } from '../types';

const RFC4226_SECRET = utf8ToBytes('12345678901234567890');

describe('HOTP — RFC 4226 Appendix D test vectors', () => {
  // [count, HMAC-SHA-1 (hex), Truncated (decimal), HOTP]
  const VECTORS: readonly (readonly [number, string, number, string])[] = [
    [0, 'cc93cf18508d94934c64b65d8ba7667fb7cde4b0', 1284755224, '755224'],
    [1, '75a48a19d4cbe100644e8ac1397eea747a2d33ab', 1094287082, '287082'],
    [2, '0bacb7fa082fef30782211938bc1c5e70416ff44', 137359152, '359152'],
    [3, '66c28227d03a2d5529262ff016a1e6ef76557ece', 1726969429, '969429'],
    [4, 'a904c900a64b35909874b33e61c5938a8e15ed1c', 1640338314, '338314'],
    [5, 'a37e783d7b7233c083d4f62926c7a25f238d0316', 868254676, '254676'],
    [6, 'bc9cd28561042c83f219324d3c607256c03272ae', 1918287922, '287922'],
    [7, 'a4fb960c0bc06e1eabb804e5b397cdc4b45596fa', 82162583, '162583'],
    [8, '1b3c89f65e6c9e883012052823443f048b4332db', 673399871, '399871'],
    [9, '1637409809a679dc698207310c8c7fc07290d9e5', 645520489, '520489'],
  ];

  it.each(VECTORS)('count %i → %s / %i / %s', (count, hmacHex, truncated, hotp) => {
    expect(dynamicTruncate(hexToBytes(hmacHex))).toBe(truncated);
    expect(generateHotp(RFC4226_SECRET, count)).toBe(hotp);
  });
});

describe('dynamicTruncate', () => {
  it('matches the worked example in RFC 4226 §5.4', () => {
    const mac = hexToBytes('1f8698690e02ca16618550ef7f19da8e945b555a');
    expect(dynamicTruncate(mac)).toBe(0x50ef7f19);
    expect(dynamicTruncate(mac) % 1_000_000).toBe(872921);
  });

  it('masks the top bit so the result is always a positive 31-bit integer', () => {
    const mac = new Uint8Array(20).fill(0xff); // offset 15, all bytes 0xff
    expect(dynamicTruncate(mac)).toBe(0x7fffffff);
  });

  it('rejects MACs shorter than SHA-1 output', () => {
    expect(() => dynamicTruncate(new Uint8Array(19))).toThrow(RangeError);
  });
});

describe('encodeCounter', () => {
  it('encodes as 8-byte big-endian', () => {
    expect(Array.from(encodeCounter(1))).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(Array.from(encodeCounter(0x0102030405))).toEqual([0, 0, 0, 0x01, 0x02, 0x03, 0x04, 0x05]);
  });

  it('handles values above 2^32 exactly', () => {
    expect(Array.from(encodeCounter(2 ** 32 + 1))).toEqual([0, 0, 0, 1, 0, 0, 0, 1]);
    expect(Array.from(encodeCounter(Number.MAX_SAFE_INTEGER))).toEqual([
      0x00, 0x1f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    ]);
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('rejects %s', (counter) => {
    expect(() => encodeCounter(counter)).toThrowError(expect.objectContaining({ code: 'INVALID_COUNTER' }));
  });
});

describe('generateHotp — runtime validation of untrusted parameters', () => {
  it('rejects an empty key', () => {
    expect(() => generateHotp(new Uint8Array(0), 0)).toThrowError(expect.objectContaining({ code: 'EMPTY_SECRET' }));
  });

  it('rejects digits other than 6/8 even if the type system is bypassed', () => {
    const digits = 7 as unknown as OtpDigits;
    expect(() => generateHotp(RFC4226_SECRET, 0, { digits })).toThrowError(
      expect.objectContaining({ code: 'INVALID_DIGITS' }),
    );
  });

  it('rejects unknown algorithms even if the type system is bypassed', () => {
    const algorithm = 'MD5' as unknown as HashAlgorithm;
    expect(() => generateHotp(RFC4226_SECRET, 0, { algorithm })).toThrowError(
      expect.objectContaining({ code: 'INVALID_ALGORITHM' }),
    );
  });

  it('zero-pads codes that start with 0', () => {
    // RFC 6238 vector: SHA1, T=0x23523EC → "07081804"
    expect(generateHotp(RFC4226_SECRET, 0x23523ec, { digits: 8 })).toBe('07081804');
  });
});
