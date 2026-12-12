/**
 * CSPRNG backed by the OS (SecRandomCopyBytes on iOS, SecureRandom on Android).
 * expo-crypto caps a single call at 1024 bytes, so larger requests are chunked.
 */
import { getRandomBytes } from 'expo-crypto';

import type { RandomBytes } from '../../crypto/aead';

const MAX_CHUNK = 1024;

export const expoRandomBytes: RandomBytes = (length) => {
  if (!Number.isSafeInteger(length) || length < 0) throw new RangeError('Invalid length.');
  const out = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += MAX_CHUNK) {
    out.set(getRandomBytes(Math.min(MAX_CHUNK, length - offset)), offset);
  }
  return out;
};
