import { describe, expect, it } from 'vitest';

import { Base64Error, base64ToBytes, bytesToBase64 } from '../base64';
import { Utf8Error, utf8Decode, utf8Encode } from '../utf8';

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe('Base64 — RFC 4648 §10 vectors', () => {
  it.each([
    ['', ''],
    ['f', 'Zg=='],
    ['fo', 'Zm8='],
    ['foo', 'Zm9v'],
    ['foob', 'Zm9vYg=='],
    ['fooba', 'Zm9vYmE='],
    ['foobar', 'Zm9vYmFy'],
  ])('%j ⇄ %s', (plain, encoded) => {
    expect(bytesToBase64(ascii(plain))).toBe(encoded);
    expect(base64ToBytes(encoded)).toEqual(ascii(plain));
  });

  it('round-trips random binary data of every length 0..64', () => {
    for (let len = 0; len <= 64; len++) {
      const bytes = crypto.getRandomValues(new Uint8Array(len));
      expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
      expect(bytesToBase64(bytes)).toBe(btoa(String.fromCharCode(...bytes)));
    }
  });

  it.each([
    ['missing padding', 'Zg'],
    ['whitespace', 'Zm9v Yg=='],
    ['newline', 'Zm9v\nYmFy'],
    ['url-safe alphabet', 'Zm9-'],
    ['padding in the middle', 'Zg==Zm9v'],
    ['too much padding', 'Z==='],
    ['non-canonical bits (1 pad)', 'Zm9='],
    ['non-canonical bits (2 pad)', 'Zh=='],
  ])('rejects %s', (_label, input) => {
    expect(() => base64ToBytes(input)).toThrow(Base64Error);
  });
});

describe('UTF-8 codec', () => {
  it.each(['', 'hello', 'Jöhn Dœ', 'пароль', '日本語', '🔐🗝️', 'a\u0000b'])(
    'matches TextEncoder/TextDecoder for %j',
    (s) => {
      const bytes = utf8Encode(s);
      expect(bytes).toEqual(new TextEncoder().encode(s));
      expect(utf8Decode(bytes)).toBe(s);
    },
  );

  it('encodes lone surrogates as U+FFFD like TextEncoder', () => {
    expect(utf8Encode('\ud800x')).toEqual(new TextEncoder().encode('\ud800x'));
  });

  it.each([
    ['overlong "/"', [0xc0, 0xaf]],
    ['overlong 3-byte', [0xe0, 0x80, 0xaf]],
    ['encoded surrogate', [0xed, 0xa0, 0x80]],
    ['above U+10FFFF', [0xf4, 0x90, 0x80, 0x80]],
    ['truncated sequence', [0xe6, 0x97]],
    ['stray continuation byte', [0x80]],
    ['invalid lead byte', [0xff]],
  ])('decoder rejects %s', (_label, bytes) => {
    expect(() => utf8Decode(Uint8Array.from(bytes))).toThrow(Utf8Error);
  });
});
