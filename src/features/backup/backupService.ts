/**
 * Backup use-cases: vault ⇄ encrypted `.sentinel` text. No file I/O here —
 * the Settings screen (Phase 4) hands the string to expo-file-system /
 * expo-sharing, and reads picked files back as text.
 */
import type { RandomBytes } from '@/core/crypto/aead';
import { BACKUP_FILE_EXTENSION, BackupError, decryptBackup, encryptBackup } from '@/core/crypto/backupCrypto';
import { VaultSchemaError, decodeVaultData, encodeVaultData, type VaultData } from '@/core/storage/vaultSchema';

export interface ExportOptions {
  randomBytes: RandomBytes;
  iterations?: number;
}

/** Encrypt the vault into a portable backup string. */
export async function exportVaultBackup(data: VaultData, password: string, options: ExportOptions): Promise<string> {
  const plaintext = encodeVaultData(data);
  try {
    return await encryptBackup(plaintext, password, options);
  } finally {
    plaintext.fill(0);
  }
}

/**
 * Decrypt and validate a backup. Nothing is written anywhere: the caller
 * shows a preview / summary and only then applies it with `applyImport`.
 *
 * @throws {BackupError}
 */
export async function readVaultBackup(fileContents: string, password: string): Promise<VaultData> {
  const plaintext = await decryptBackup(fileContents, password);
  try {
    return decodeVaultData(plaintext);
  } catch (error) {
    if (error instanceof VaultSchemaError) {
      throw new BackupError('INVALID_CONTENTS', 'The backup decrypted correctly but its contents are invalid.');
    }
    throw error;
  } finally {
    plaintext.fill(0);
  }
}

/** `sentinelotp-2026-12-12.sentinel` (local date; no account info in the name). */
export function backupFileName(now: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `sentinelotp-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}${BACKUP_FILE_EXTENSION}`;
}
