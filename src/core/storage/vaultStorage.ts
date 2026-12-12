/**
 * Encrypted vault persistence.
 *
 *   SecureStore (Keystore / Keychain) ── VMK (32 random bytes)
 *                                          │ AES-256-GCM, fresh 96-bit IV per write
 *   documentDirectory/vault.v1.json  ◄─────┘ ciphertext only
 *
 * This module is platform-agnostic: native capabilities arrive through the
 * `KeyStore`, `VaultFileSystem` and `RandomBytes` ports, so the full
 * lifecycle — first launch, reopen, crash recovery, key loss, tampering — is
 * unit-tested in Node. Expo adapters live in `./adapters`.
 *
 * Lifecycle (biometric gate = ADR-4 option A):
 *   unlock  → `openVault()` → `VaultSession` (holds VMK + decrypted data)
 *   edit    → `session.save(data)` (serialized, atomic)
 *   lock    → `session.close()` zeroes the VMK; caller drops decrypted state
 */
import {
  AES_256_KEY_BYTES,
  AuthenticationError,
  GCM_IV_BYTES,
  openAesGcm,
  sealAesGcm,
  type RandomBytes,
} from '../crypto/aead';
import { Base64Error, base64ToBytes, bytesToBase64 } from '../crypto/base64';
import { utf8Encode } from '../crypto/utf8';
import { EMPTY_VAULT, VaultSchemaError, decodeVaultData, encodeVaultData, type VaultData } from './vaultSchema';

// ─── Ports ────────────────────────────────────────────────────────────────────

/** Hardware-backed storage for the single 256-bit Vault Master Key. */
export interface KeyStore {
  /** Returns `null` when no key exists. Rejects if the keystore is unavailable. */
  getKey(): Promise<Uint8Array | null>;
  setKey(key: Uint8Array): Promise<void>;
  deleteKey(): Promise<void>;
}

export type VaultFileName = 'vault' | 'vault.tmp';

/** Minimal file operations; `replace` must rename `from` over `to`. */
export interface VaultFileSystem {
  read(name: VaultFileName): Promise<string | null>;
  write(name: VaultFileName, contents: string): Promise<void>;
  replace(from: VaultFileName, to: VaultFileName): Promise<void>;
  remove(name: VaultFileName): Promise<void>;
}

export interface VaultDeps {
  keyStore: KeyStore;
  fs: VaultFileSystem;
  randomBytes: RandomBytes;
}

// ─── Errors ───────────────────────────────────────────────────────────────────

export type VaultErrorCode =
  /** Vault file exists but the VMK is gone (keystore wiped, device restore). Data is unrecoverable without a backup. */
  | 'KEY_MISSING'
  /** VMK in the keystore is malformed. */
  | 'KEY_INVALID'
  /** GCM authentication failed: file modified, or it belongs to a different key. */
  | 'TAMPERED'
  /** File decrypted but is not a structurally valid vault. */
  | 'CORRUPTED'
  /** Session was closed (vault locked). */
  | 'LOCKED';

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

// ─── Envelope ─────────────────────────────────────────────────────────────────

const VAULT_FORMAT = 'sentinelotp-vault';
const VAULT_VERSION = 1;
const VAULT_CIPHER = 'AES-256-GCM';
const VAULT_AAD = utf8Encode(`${VAULT_FORMAT}|${VAULT_VERSION}|${VAULT_CIPHER}`);

interface VaultEnvelopeV1 {
  format: typeof VAULT_FORMAT;
  version: typeof VAULT_VERSION;
  cipher: typeof VAULT_CIPHER;
  iv: string;
  ciphertext: string;
}

export function sealVault(data: VaultData, vmk: Uint8Array, randomBytes: RandomBytes): string {
  const plaintext = encodeVaultData(data);
  try {
    const { iv, ciphertext } = sealAesGcm(vmk, plaintext, VAULT_AAD, randomBytes);
    const envelope: VaultEnvelopeV1 = {
      format: VAULT_FORMAT,
      version: VAULT_VERSION,
      cipher: VAULT_CIPHER,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(ciphertext),
    };
    return JSON.stringify(envelope);
  } finally {
    plaintext.fill(0);
  }
}

/** Structural check only (no key needed). Used for crash recovery. */
function parseEnvelope(contents: string): { iv: Uint8Array; ciphertext: Uint8Array } | null {
  try {
    const raw: unknown = JSON.parse(contents);
    if (typeof raw !== 'object' || raw === null) return null;
    const e = raw as Partial<Record<keyof VaultEnvelopeV1, unknown>>;
    if (e.format !== VAULT_FORMAT || e.version !== VAULT_VERSION || e.cipher !== VAULT_CIPHER) return null;
    if (typeof e.iv !== 'string' || typeof e.ciphertext !== 'string') return null;
    const iv = base64ToBytes(e.iv);
    if (iv.length !== GCM_IV_BYTES) return null;
    return { iv, ciphertext: base64ToBytes(e.ciphertext) };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof Base64Error) return null;
    throw error;
  }
}

/** @throws {VaultError} TAMPERED / CORRUPTED */
export function openVaultEnvelope(contents: string, vmk: Uint8Array): VaultData {
  const envelope = parseEnvelope(contents);
  if (envelope === null) throw new VaultError('CORRUPTED', 'Vault file is unreadable.');

  let plaintext: Uint8Array;
  try {
    plaintext = openAesGcm(vmk, envelope.iv, envelope.ciphertext, VAULT_AAD);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new VaultError('TAMPERED', 'Vault failed integrity verification.');
    }
    throw error;
  }
  try {
    return decodeVaultData(plaintext);
  } catch (error) {
    if (error instanceof VaultSchemaError) {
      throw new VaultError('CORRUPTED', 'Vault contents are invalid.');
    }
    throw error;
  } finally {
    plaintext.fill(0);
  }
}

// ─── Session ──────────────────────────────────────────────────────────────────

export type OpenStatus =
  /** No vault existed; a new VMK + empty vault were created. */
  | 'created'
  /** A stale VMK without a vault was found (iOS keeps Keychain items across reinstalls) and was rotated. */
  | 'created-rotated-stale-key'
  /** Existing vault decrypted. */
  | 'opened'
  /** Previous write was interrupted after the old file was replaced; recovered from the temp file. */
  | 'opened-recovered';

export interface VaultSession {
  readonly status: OpenStatus;
  readonly data: VaultData;
  /** Encrypt and atomically persist. Calls are serialized in order. */
  save(data: VaultData): Promise<void>;
  /** Zero the VMK. Further `save` calls reject with `LOCKED`. Idempotent. */
  close(): void;
  readonly isOpen: boolean;
}

async function loadKey(keyStore: KeyStore): Promise<Uint8Array | null> {
  const key = await keyStore.getKey();
  if (key !== null && key.length !== AES_256_KEY_BYTES) {
    key.fill(0);
    throw new VaultError('KEY_INVALID', 'Vault key in secure storage is malformed.');
  }
  return key;
}

async function writeAtomic(fs: VaultFileSystem, contents: string): Promise<void> {
  // 1. Write the complete new version beside the live file.
  await fs.write('vault.tmp', contents);
  // 2. Rename over the live file. If the platform's replace is not atomic and
  //    we crash mid-way, `openVault` recovers from the (complete) temp file.
  await fs.replace('vault.tmp', 'vault');
}

/**
 * Open (or create) the vault. Call only after the biometric gate passed.
 *
 * @throws {VaultError} KEY_MISSING / KEY_INVALID / TAMPERED / CORRUPTED
 */
export async function openVault(deps: VaultDeps): Promise<VaultSession> {
  const { keyStore, fs, randomBytes } = deps;

  let contents = await fs.read('vault');
  const temp = await fs.read('vault.tmp');
  let status: OpenStatus = 'opened';

  if (contents === null && temp !== null && parseEnvelope(temp) !== null) {
    // Crash between "old file removed" and "temp renamed": temp is complete.
    await fs.replace('vault.tmp', 'vault');
    contents = temp;
    status = 'opened-recovered';
  } else if (temp !== null) {
    // Either a half-written temp (crash during step 1) or a leftover; the live file wins.
    await fs.remove('vault.tmp');
  }

  let vmk = await loadKey(keyStore);
  let data: VaultData;

  if (contents === null) {
    // First launch — or the Keychain outlived an uninstall (iOS). Never reuse a
    // key whose history we can't see: always start the new vault on a fresh VMK.
    status = vmk === null ? 'created' : 'created-rotated-stale-key';
    vmk?.fill(0);
    vmk = randomBytes(AES_256_KEY_BYTES);
    if (vmk.length !== AES_256_KEY_BYTES) throw new RangeError('RNG returned the wrong number of bytes.');
    // Key first: a crash after this leaves "key without vault", which the
    // branch above handles by rotating. The reverse order could strand a vault.
    await keyStore.setKey(vmk);
    data = EMPTY_VAULT;
    await writeAtomic(fs, sealVault(data, vmk, randomBytes));
  } else {
    if (vmk === null) {
      // Do NOT delete anything: the user may still restore the key (e.g. iOS
      // Keychain restore) or wants to export the ciphertext for support.
      throw new VaultError(
        'KEY_MISSING',
        'The vault key is no longer available on this device. Restore from a backup or reset the vault.',
      );
    }
    try {
      data = openVaultEnvelope(contents, vmk);
    } catch (error) {
      vmk.fill(0);
      throw error;
    }
  }

  return createSession(status, data, vmk, deps);
}

function createSession(status: OpenStatus, initial: VaultData, vmk: Uint8Array, deps: VaultDeps): VaultSession {
  let open = true;
  let current = initial;
  let queue: Promise<void> = Promise.resolve();

  return {
    status,
    get data() {
      return current;
    },
    get isOpen() {
      return open;
    },
    save(data: VaultData): Promise<void> {
      const run = async (): Promise<void> => {
        if (!open) throw new VaultError('LOCKED', 'Vault is locked.');
        // Encrypt synchronously so a concurrent close() can't zero the key mid-seal.
        const sealed = sealVault(data, vmk, deps.randomBytes);
        await writeAtomic(deps.fs, sealed);
        current = data;
      };
      const next = queue.then(run, run);
      // Keep the chain alive even if this save fails; the caller still sees the rejection.
      queue = next.catch(() => undefined);
      return next;
    },
    close(): void {
      if (!open) return;
      open = false;
      vmk.fill(0);
    },
  };
}

/**
 * Irreversibly destroy the vault and its key ("Reset vault" after KEY_MISSING,
 * or before restoring a backup in Overwrite mode on a broken install).
 */
export async function destroyVault(deps: Pick<VaultDeps, 'keyStore' | 'fs'>): Promise<void> {
  await deps.fs.remove('vault');
  await deps.fs.remove('vault.tmp');
  await deps.keyStore.deleteKey();
}

/** Exposed for diagnostics UI ("vault key present / vault file present"). */
export async function probeVault(deps: Pick<VaultDeps, 'keyStore' | 'fs'>): Promise<{
  hasFile: boolean;
  hasKey: boolean;
}> {
  const [file, key] = await Promise.all([deps.fs.read('vault'), deps.keyStore.getKey()]);
  key?.fill(0);
  return { hasFile: file !== null, hasKey: key !== null };
}
