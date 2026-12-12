/**
 * File I/O for backup export/import (expo-file-system).
 *
 * Exported backups are written to a dedicated cache sub-directory only long
 * enough to hand them to the share sheet, then deleted. Because some share
 * targets read the file asynchronously after the sheet closes, anything left
 * behind (e.g. after a crash) is swept on the next app start. The contents
 * are encrypted either way; this is hygiene, not the security boundary.
 */
import { Directory, File, Paths } from 'expo-file-system';

import { MAX_BACKUP_FILE_BYTES } from '@/core/crypto/backupCrypto';

const exportDir = () => new Directory(Paths.cache, 'sentinel-export');

export async function writeExportFile(fileName: string, contents: string): Promise<File> {
  const dir = exportDir();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, fileName);
  if (file.exists) file.delete();
  file.create();
  await file.write(contents);
  return file;
}

export function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Best effort: swept on next start.
  }
}

/** Remove leftovers from interrupted exports. Safe to call at any time. */
export function sweepExportFiles(): void {
  try {
    const dir = exportDir();
    if (dir.exists) dir.delete();
  } catch {
    // Best effort.
  }
}

export class BackupFileTooLargeError extends Error {
  constructor() {
    super('Backup file is too large');
    this.name = 'BackupFileTooLargeError';
  }
}

/**
 * Read a picked backup (already copied into the cache by the document picker),
 * enforcing the size cap before reading, then delete the cached copy.
 */
export async function readPickedFile(uri: string): Promise<string> {
  const file = new File(uri);
  try {
    if (file.size > MAX_BACKUP_FILE_BYTES) throw new BackupFileTooLargeError();
    return await file.text();
  } finally {
    deleteQuietly(file);
  }
}
