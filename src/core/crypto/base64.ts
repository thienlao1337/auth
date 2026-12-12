/**
 * Strict RFC 4648 §4 Base64 (standard alphabet, padded).
 *
 * Hand-written rather than relying on `atob`/`btoa` because:
 *   - `atob` works on "binary strings" (Latin-1), not bytes, and silently
 *     accepts whitespace and some non-canonical inputs;
 *   - envelope fields (salt, IV, ciphertext) must decode *canonically*: one
 *     and only one encoding per byte string, so a tampered file can't hide
 *     extra bits in padding or whitespace.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const DECODE_TABLE: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) table[ALPHABET.charCodeAt(i)] = i;
  return table;
})();

export class Base64Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Base64Error';
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number);
    out +=
      ALPHABET.charAt((n >>> 18) & 63) +
      ALPHABET.charAt((n >>> 12) & 63) +
      ALPHABET.charAt((n >>> 6) & 63) +
      ALPHABET.charAt(n & 63);
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = (bytes[i] as number) << 16;
    out += `${ALPHABET.charAt((n >>> 18) & 63)}${ALPHABET.charAt((n >>> 12) & 63)}==`;
  } else if (rest === 2) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8);
    out += `${ALPHABET.charAt((n >>> 18) & 63)}${ALPHABET.charAt((n >>> 12) & 63)}${ALPHABET.charAt((n >>> 6) & 63)}=`;
  }
  return out;
}

function sextet(input: string, index: number): number {
  const code = input.charCodeAt(index);
  const value = code < 128 ? (DECODE_TABLE[code] as number) : -1;
  if (value < 0) throw new Base64Error('Invalid Base64 character.');
  return value;
}

/**
 * Decode canonical, padded Base64. Rejects whitespace, missing/extra padding
 * and non-zero padding bits.
 *
 * @throws {Base64Error}
 */
export function base64ToBytes(input: string): Uint8Array {
  if (input.length % 4 !== 0) throw new Base64Error('Base64 length must be a multiple of 4.');
  if (input.length === 0) return new Uint8Array(0);

  const padding = input.endsWith('==') ? 2 : input.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((input.length / 4) * 3 - padding);
  const fullQuads = padding === 0 ? input.length / 4 : input.length / 4 - 1;

  let o = 0;
  for (let q = 0; q < fullQuads; q++) {
    const i = q * 4;
    const n =
      (sextet(input, i) << 18) | (sextet(input, i + 1) << 12) | (sextet(input, i + 2) << 6) | sextet(input, i + 3);
    out[o++] = (n >>> 16) & 0xff;
    out[o++] = (n >>> 8) & 0xff;
    out[o++] = n & 0xff;
  }

  if (padding > 0) {
    const i = fullQuads * 4;
    const a = sextet(input, i);
    const b = sextet(input, i + 1);
    if (padding === 2) {
      if ((b & 0x0f) !== 0) throw new Base64Error('Non-canonical Base64 padding bits.');
      out[o] = (a << 2) | (b >>> 4);
    } else {
      const c = sextet(input, i + 2);
      if ((c & 0x03) !== 0) throw new Base64Error('Non-canonical Base64 padding bits.');
      out[o++] = (a << 2) | (b >>> 4);
      out[o] = ((b & 0x0f) << 4) | (c >>> 2);
    }
  }
  return out;
}
