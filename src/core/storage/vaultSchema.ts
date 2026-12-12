/**
 * Plaintext vault model + strict validation.
 *
 * The same validator runs on (a) data decrypted from the device vault and
 * (b) data decrypted from an imported backup — the latter is attacker-
 * reachable input, so nothing is trusted just because GCM verified it
 * (GCM proves *who encrypted it*, not that it is well-formed).
 *
 * Validated objects are rebuilt field-by-field, so unknown properties are
 * dropped and prototype tricks (`__proto__`, getters) never reach the store.
 */
import type { RandomBytes } from '../crypto/aead';
import { normalizeBase32 } from '../crypto/base32';
import { utf8Decode, utf8Encode } from '../crypto/utf8';
import { isHashAlgorithm, isOtpDigits, isValidPeriod, type OtpAccountParams } from '../crypto/types';

export const VAULT_SCHEMA_VERSION = 1;
export const MAX_ACCOUNTS = 10_000;
export const MAX_TEXT_LENGTH = 256;
const ID_PATTERN = /^[0-9a-f]{32}$/;

export type VaultAccount = OtpAccountParams & {
  /** 128-bit random hex id. */
  id: string;
  /** Unix ms. */
  createdAt: number;
};

export interface VaultData {
  schemaVersion: typeof VAULT_SCHEMA_VERSION;
  accounts: VaultAccount[];
}

export const EMPTY_VAULT: VaultData = Object.freeze({
  schemaVersion: VAULT_SCHEMA_VERSION,
  accounts: [],
}) as VaultData;

export class VaultSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultSchemaError';
  }
}

/**
 * Two accounts are "the same" when they would generate the same codes.
 * Labels are ignored: a renamed account is still a duplicate.
 */
export function accountFingerprint(a: OtpAccountParams): string {
  const timing = a.type === 'totp' ? `p${a.period}` : 'hotp';
  return `${a.type}|${a.secret}|${a.algorithm}|${a.digits}|${timing}`;
}

export function createAccountId(randomBytes: RandomBytes): string {
  const bytes = randomBytes(16);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return hex;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, field: string, index: number): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) {
    throw new VaultSchemaError(`Account #${index}: "${field}" must be a string ≤ ${MAX_TEXT_LENGTH} chars.`);
  }
  return value;
}

function parseAccount(raw: unknown, index: number): VaultAccount {
  if (!isRecord(raw)) throw new VaultSchemaError(`Account #${index} is not an object.`);

  const id = raw.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new VaultSchemaError(`Account #${index}: invalid id.`);
  }
  const createdAt = raw.createdAt;
  if (typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt < 0) {
    throw new VaultSchemaError(`Account #${index}: invalid createdAt.`);
  }

  const issuer = text(raw.issuer, 'issuer', index);
  const accountName = text(raw.accountName, 'accountName', index);
  if (issuer.trim() === '' && accountName.trim() === '') {
    throw new VaultSchemaError(`Account #${index}: needs an issuer or account name.`);
  }

  if (typeof raw.secret !== 'string') throw new VaultSchemaError(`Account #${index}: missing secret.`);
  let secret: string;
  try {
    secret = normalizeBase32(raw.secret);
  } catch {
    throw new VaultSchemaError(`Account #${index}: secret is not valid Base32.`);
  }

  const { algorithm, digits } = raw;
  if (!isHashAlgorithm(algorithm)) throw new VaultSchemaError(`Account #${index}: invalid algorithm.`);
  if (!isOtpDigits(digits)) throw new VaultSchemaError(`Account #${index}: invalid digits.`);

  const base = { id, createdAt, issuer, accountName, secret, algorithm, digits };

  if (raw.type === 'totp') {
    if (!isValidPeriod(raw.period)) throw new VaultSchemaError(`Account #${index}: invalid period.`);
    return { ...base, type: 'totp', period: raw.period };
  }
  if (raw.type === 'hotp') {
    const counter = raw.counter;
    if (typeof counter !== 'number' || !Number.isSafeInteger(counter) || counter < 0) {
      throw new VaultSchemaError(`Account #${index}: invalid counter.`);
    }
    return { ...base, type: 'hotp', counter };
  }
  throw new VaultSchemaError(`Account #${index}: unknown type.`);
}

/** @throws {VaultSchemaError} */
export function parseVaultData(raw: unknown): VaultData {
  if (!isRecord(raw)) throw new VaultSchemaError('Vault is not an object.');
  if (raw.schemaVersion !== VAULT_SCHEMA_VERSION) {
    throw new VaultSchemaError('Unsupported vault schema version.');
  }
  const { accounts } = raw;
  if (!Array.isArray(accounts)) throw new VaultSchemaError('Vault accounts must be an array.');
  if (accounts.length > MAX_ACCOUNTS) throw new VaultSchemaError('Too many accounts.');

  const parsed = accounts.map((a, i) => parseAccount(a, i));
  const ids = new Set<string>();
  for (const account of parsed) {
    if (ids.has(account.id)) throw new VaultSchemaError('Duplicate account id.');
    ids.add(account.id);
  }
  return { schemaVersion: VAULT_SCHEMA_VERSION, accounts: parsed };
}

/** Serialize to UTF-8 JSON bytes. Callers should `.fill(0)` the result after encrypting. */
export function encodeVaultData(data: VaultData): Uint8Array {
  return utf8Encode(JSON.stringify(parseVaultData(data)));
}

/** @throws {VaultSchemaError} */
export function decodeVaultData(bytes: Uint8Array): VaultData {
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(bytes));
  } catch {
    throw new VaultSchemaError('Vault payload is not valid JSON.');
  }
  return parseVaultData(raw);
}
