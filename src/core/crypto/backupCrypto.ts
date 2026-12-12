/**
 * Portable encrypted backup envelope (`*.sentinel`), format v1.
 *
 *   key        = PBKDF2-HMAC-SHA256(NFKC(password), salt[16], iterations) → 32 bytes
 *   ciphertext = AES-256-GCM(key, iv[12], plaintext, AAD = canonical header)
 *
 * The file is JSON so it is inspectable and forward-compatible:
 *
 *   {
 *     "format": "sentinelotp-backup",
 *     "version": 1,
 *     "kdf":    { "name": "PBKDF2-HMAC-SHA256", "iterations": 600000, "salt": "<b64>" },
 *     "cipher": { "name": "AES-256-GCM", "iv": "<b64>" },
 *     "ciphertext": "<b64, includes 16-byte tag>"
 *   }
 *
 * Every header field is re-serialized canonically and bound as GCM AAD, so
 * editing any of them (e.g. lowering `iterations`) breaks authentication.
 * This module is payload-agnostic (bytes in, bytes out); schema validation of
 * the decrypted vault lives in the storage layer.
 */
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { AES_256_KEY_BYTES, AuthenticationError, GCM_IV_BYTES, openAesGcm, sealAesGcm, type RandomBytes } from './aead';
import { Base64Error, base64ToBytes, bytesToBase64 } from './base64';
import { utf8Encode } from './utf8';

export const BACKUP_FORMAT = 'sentinelotp-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_FILE_EXTENSION = '.sentinel';
export const BACKUP_MIME_TYPE = 'application/json';

const KDF_NAME = 'PBKDF2-HMAC-SHA256';
const CIPHER_NAME = 'AES-256-GCM';

/** OWASP Password Storage Cheat Sheet (2023+) for PBKDF2-HMAC-SHA256. */
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
/** Imports below this are refused (a legitimate SentinelOTP never writes one). */
export const MIN_PBKDF2_ITERATIONS = 100_000;
/** Imports above this are refused *before* derivation, so a crafted file can't hang the app. */
export const MAX_PBKDF2_ITERATIONS = 10_000_000;
export const SALT_BYTES = 16;
export const MIN_BACKUP_PASSWORD_LENGTH = 8;
/** Hard cap on accepted file size (a vault of 1 000 accounts is ~250 KB). */
export const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024;

export type BackupErrorCode =
  | 'WEAK_PASSWORD'
  | 'FILE_TOO_LARGE'
  | 'NOT_A_BACKUP'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_PARAMETERS'
  | 'WRONG_PASSWORD_OR_CORRUPTED'
  /** Decrypted fine, but the payload is not a valid vault (buggy/foreign writer). */
  | 'INVALID_CONTENTS';

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}

interface BackupHeaderV1 {
  format: typeof BACKUP_FORMAT;
  version: 1;
  kdf: { name: typeof KDF_NAME; iterations: number; salt: string };
  cipher: { name: typeof CIPHER_NAME; iv: string };
}

interface BackupEnvelopeV1 extends BackupHeaderV1 {
  ciphertext: string;
}

export interface EncryptBackupOptions {
  randomBytes: RandomBytes;
  /** Override for tests / future tuning. Must be within the accepted bounds. */
  iterations?: number;
}

/**
 * Canonical AAD: fixed field order, explicit separators, no JSON whitespace
 * ambiguity. Built from *parsed* values on import, so the bytes the tag covers
 * are exactly what the code acted on.
 */
function headerAad(h: BackupHeaderV1): Uint8Array {
  return utf8Encode(
    [h.format, h.version, h.kdf.name, h.kdf.iterations, h.kdf.salt, h.cipher.name, h.cipher.iv].join('|'),
  );
}

/**
 * NFKC so the same password typed on different keyboards / OSes (composed vs
 * decomposed "é", full-width digits, …) derives the same key.
 */
export function normalizePassword(password: string): string {
  try {
    return password.normalize('NFKC');
  } catch {
    // Engines built without ICU may lack normalize(); ASCII passwords are unaffected.
    return password;
  }
}

function passwordBytes(password: string): Uint8Array {
  return utf8Encode(normalizePassword(password));
}

function isValidIterations(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= MIN_PBKDF2_ITERATIONS && n <= MAX_PBKDF2_ITERATIONS;
}

async function deriveBackupKey(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const pw = passwordBytes(password);
  try {
    // asyncTick: yield to the JS event loop every ~10 ms so the UI (spinner,
    // animations) stays responsive during a multi-second derivation on Hermes.
    return await pbkdf2Async(sha256, pw, salt, {
      c: iterations,
      dkLen: AES_256_KEY_BYTES,
      asyncTick: 10,
    });
  } finally {
    pw.fill(0);
  }
}

/**
 * Encrypt `plaintext` into a self-contained backup file (JSON string).
 *
 * @throws {BackupError} WEAK_PASSWORD / INVALID_PARAMETERS
 */
export async function encryptBackup(
  plaintext: Uint8Array,
  password: string,
  options: EncryptBackupOptions,
): Promise<string> {
  if ([...normalizePassword(password)].length < MIN_BACKUP_PASSWORD_LENGTH) {
    throw new BackupError(
      'WEAK_PASSWORD',
      `Backup password must be at least ${MIN_BACKUP_PASSWORD_LENGTH} characters.`,
    );
  }
  const iterations = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  if (!isValidIterations(iterations)) {
    throw new BackupError('INVALID_PARAMETERS', 'PBKDF2 iteration count is out of range.');
  }

  const salt = options.randomBytes(SALT_BYTES);
  if (salt.length !== SALT_BYTES) throw new RangeError('RNG returned the wrong number of bytes.');

  const key = await deriveBackupKey(password, salt, iterations);
  try {
    // The IV is generated inside sealAesGcm, but the AAD must include it, so
    // draw it first and feed it through a one-shot RNG wrapper.
    const iv = options.randomBytes(GCM_IV_BYTES);
    const header: BackupHeaderV1 = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      kdf: { name: KDF_NAME, iterations, salt: bytesToBase64(salt) },
      cipher: { name: CIPHER_NAME, iv: bytesToBase64(iv) },
    };
    const sealed = sealAesGcm(key, plaintext, headerAad(header), () => iv);
    const envelope: BackupEnvelopeV1 = { ...header, ciphertext: bytesToBase64(sealed.ciphertext) };
    return JSON.stringify(envelope, null, 2);
  } finally {
    key.fill(0);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function notABackup(): never {
  throw new BackupError('NOT_A_BACKUP', 'This file is not a SentinelOTP backup.');
}

function decodeField(value: unknown, expectedLength?: number): Uint8Array {
  if (typeof value !== 'string') return notABackup();
  try {
    const bytes = base64ToBytes(value);
    if (expectedLength !== undefined && bytes.length !== expectedLength) {
      throw new BackupError('INVALID_PARAMETERS', 'Backup header has an invalid salt or IV length.');
    }
    return bytes;
  } catch (error) {
    if (error instanceof Base64Error) return notABackup();
    throw error;
  }
}

/**
 * Parse and structurally validate a backup file without decrypting it.
 * Useful for showing "this looks like a backup, enter its password" early.
 *
 * @throws {BackupError}
 */
export function inspectBackup(fileContents: string): { iterations: number } {
  return parseEnvelope(fileContents).header.kdf;
}

function parseEnvelope(fileContents: string): {
  header: BackupHeaderV1;
  salt: Uint8Array;
  iv: Uint8Array;
  ciphertext: Uint8Array;
} {
  if (fileContents.length > MAX_BACKUP_FILE_BYTES) {
    throw new BackupError('FILE_TOO_LARGE', 'This file is too large to be a SentinelOTP backup.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fileContents);
  } catch {
    return notABackup();
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) return notABackup();

  if (raw.version !== BACKUP_VERSION) {
    throw new BackupError(
      'UNSUPPORTED_VERSION',
      'This backup was created by a newer or unknown version of SentinelOTP.',
    );
  }

  const { kdf, cipher } = raw;
  if (!isRecord(kdf) || !isRecord(cipher)) return notABackup();
  if (kdf.name !== KDF_NAME || cipher.name !== CIPHER_NAME) {
    throw new BackupError('INVALID_PARAMETERS', 'Unsupported key-derivation or cipher algorithm.');
  }
  if (!isValidIterations(kdf.iterations)) {
    throw new BackupError('INVALID_PARAMETERS', 'Backup key-derivation parameters are out of range.');
  }

  const salt = decodeField(kdf.salt, SALT_BYTES);
  const iv = decodeField(cipher.iv, GCM_IV_BYTES);
  const ciphertext = decodeField(raw.ciphertext);

  const header: BackupHeaderV1 = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kdf: { name: KDF_NAME, iterations: kdf.iterations, salt: bytesToBase64(salt) },
    cipher: { name: CIPHER_NAME, iv: bytesToBase64(iv) },
  };
  return { header, salt, iv, ciphertext };
}

/**
 * Decrypt a backup file. GCM authentication covers ciphertext *and* header,
 * so a wrong password, a flipped bit anywhere, or an edited parameter all
 * surface as the same `WRONG_PASSWORD_OR_CORRUPTED` error — no oracle.
 *
 * @throws {BackupError}
 */
export async function decryptBackup(fileContents: string, password: string): Promise<Uint8Array> {
  const { header, salt, iv, ciphertext } = parseEnvelope(fileContents);
  const key = await deriveBackupKey(password, salt, header.kdf.iterations);
  try {
    return openAesGcm(key, iv, ciphertext, headerAad(header));
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new BackupError(
        'WRONG_PASSWORD_OR_CORRUPTED',
        'Wrong password, or the backup file is damaged or was modified.',
      );
    }
    throw error;
  } finally {
    key.fill(0);
  }
}
