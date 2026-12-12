/**
 * AES-256-GCM sealing / opening with an injected CSPRNG.
 *
 * Nonce strategy: a fresh random 96-bit IV for every seal. NIST SP 800-38D
 * bounds random-IV GCM to 2^32 invocations per key; the vault re-encrypts on
 * every edit, which is many orders of magnitude below that.
 */
import { gcm } from '@noble/ciphers/aes.js';

export const AES_256_KEY_BYTES = 32;
export const GCM_IV_BYTES = 12;
export const GCM_TAG_BYTES = 16;

/**
 * Source of cryptographically secure random bytes. Production wires this to
 * `expo-crypto`'s `getRandomBytes` (native SecRandomCopyBytes / SecureRandom);
 * tests may inject a deterministic source.
 */
export type RandomBytes = (length: number) => Uint8Array;

/**
 * Thrown when GCM authentication fails. Deliberately carries no detail:
 * "wrong key", "wrong password" and "tampered ciphertext" must be
 * indistinguishable to avoid giving an attacker an oracle.
 */
export class AuthenticationError extends Error {
  constructor() {
    super('Decryption failed: wrong key or the data was modified.');
    this.name = 'AuthenticationError';
  }
}

export interface SealedBox {
  iv: Uint8Array;
  /** Ciphertext with the 16-byte GCM tag appended. */
  ciphertext: Uint8Array;
}

function assertKey(key: Uint8Array): void {
  if (key.length !== AES_256_KEY_BYTES) {
    throw new RangeError(`AES-256 key must be ${AES_256_KEY_BYTES} bytes.`);
  }
}

export function sealAesGcm(
  key: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
  randomBytes: RandomBytes,
): SealedBox {
  assertKey(key);
  const iv = randomBytes(GCM_IV_BYTES);
  if (iv.length !== GCM_IV_BYTES) throw new RangeError('RNG returned the wrong number of bytes.');
  const ciphertext = gcm(key, iv, aad).encrypt(plaintext);
  return { iv, ciphertext };
}

/** @throws {AuthenticationError} on any tag mismatch. */
export function openAesGcm(key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array): Uint8Array {
  assertKey(key);
  if (iv.length !== GCM_IV_BYTES || ciphertext.length < GCM_TAG_BYTES) {
    throw new AuthenticationError();
  }
  try {
    return gcm(key, iv, aad).decrypt(ciphertext);
  } catch {
    throw new AuthenticationError();
  }
}
