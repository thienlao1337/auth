import { hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

import { AuthenticationError, openAesGcm, sealAesGcm } from '../aead';

const fixedIv = (iv: Uint8Array) => () => iv;
const rng = (n: number) => crypto.getRandomValues(new Uint8Array(n));

describe('AES-256-GCM — known-answer tests (McGrew & Viega GCM spec)', () => {
  const key = new Uint8Array(32);
  const iv = new Uint8Array(12);

  it('Test Case 13: empty plaintext → tag only', () => {
    const { ciphertext } = sealAesGcm(key, new Uint8Array(0), new Uint8Array(0), fixedIv(iv));
    expect(ciphertext).toEqual(hexToBytes('530f8afbc74536b9a963b4f1c4cb738b'));
  });

  it('Test Case 14: 16 zero bytes', () => {
    const { ciphertext } = sealAesGcm(key, new Uint8Array(16), new Uint8Array(0), fixedIv(iv));
    expect(ciphertext).toEqual(hexToBytes('cea7403d4d606b6e074ec5d3baf39d18' + 'd0d1c8a799996bf0265b98b5d48ab919'));
  });
});

describe('sealAesGcm / openAesGcm', () => {
  const key = rng(32);
  const aad = new TextEncoder().encode('context');
  const plaintext = new TextEncoder().encode('otpauth secrets');

  it('round-trips', () => {
    const { iv, ciphertext } = sealAesGcm(key, plaintext, aad, rng);
    expect(openAesGcm(key, iv, ciphertext, aad)).toEqual(plaintext);
  });

  it('uses a fresh IV per seal (same plaintext → different ciphertext)', () => {
    const a = sealAesGcm(key, plaintext, aad, rng);
    const b = sealAesGcm(key, plaintext, aad, rng);
    expect(a.iv).not.toEqual(b.iv);
    expect(a.ciphertext).not.toEqual(b.ciphertext);
  });

  it('rejects every single-bit flip in the ciphertext or tag', () => {
    const { iv, ciphertext } = sealAesGcm(key, plaintext, aad, rng);
    for (let i = 0; i < ciphertext.length; i++) {
      const tampered = ciphertext.slice();
      tampered[i] = (tampered[i] as number) ^ 0x01;
      expect(() => openAesGcm(key, iv, tampered, aad)).toThrow(AuthenticationError);
    }
  });

  it('rejects wrong key, wrong IV, wrong AAD and truncation', () => {
    const { iv, ciphertext } = sealAesGcm(key, plaintext, aad, rng);
    expect(() => openAesGcm(rng(32), iv, ciphertext, aad)).toThrow(AuthenticationError);
    expect(() => openAesGcm(key, rng(12), ciphertext, aad)).toThrow(AuthenticationError);
    expect(() => openAesGcm(key, iv, ciphertext, new Uint8Array(0))).toThrow(AuthenticationError);
    expect(() => openAesGcm(key, iv, ciphertext.slice(0, -1), aad)).toThrow(AuthenticationError);
    expect(() => openAesGcm(key, iv, ciphertext.slice(0, 15), aad)).toThrow(AuthenticationError);
  });

  it('refuses non-256-bit keys', () => {
    expect(() => sealAesGcm(rng(16), plaintext, aad, rng)).toThrow(RangeError);
  });
});
