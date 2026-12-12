/** User-facing explanations for backup failures (UI copy lives here, not in the crypto layer). */
import { BackupError, MIN_BACKUP_PASSWORD_LENGTH } from '@/core/crypto/backupCrypto';

import type { ImportSummary } from './applyImport';

export function describeBackupError(error: unknown): string {
  if (!(error instanceof BackupError)) return 'Something went wrong. Your vault was not changed.';
  switch (error.code) {
    case 'WRONG_PASSWORD_OR_CORRUPTED':
      return 'Wrong password — or the file was modified or damaged. Nothing was imported.';
    case 'NOT_A_BACKUP':
      return 'This file is not a SentinelOTP backup.';
    case 'FILE_TOO_LARGE':
      return 'This file is too large to be a SentinelOTP backup.';
    case 'UNSUPPORTED_VERSION':
      return 'This backup was made by a newer version of SentinelOTP. Update the app and try again.';
    case 'INVALID_PARAMETERS':
      return 'The backup header is damaged or uses unsupported settings. Nothing was imported.';
    case 'INVALID_CONTENTS':
      return 'The backup decrypted, but its contents are invalid. Nothing was imported.';
    case 'WEAK_PASSWORD':
      return `Use a password of at least ${MIN_BACKUP_PASSWORD_LENGTH} characters.`;
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function describeImportSummary(s: ImportSummary, tense: 'preview' | 'done' = 'preview'): string {
  const done = tense === 'done';
  if (s.mode === 'overwrite') {
    return `${done ? 'Replaced' : 'Replaces'} ${plural(s.removed, 'current account')} with ${plural(s.added, 'account')} from the backup.`;
  }
  const parts = [`${done ? 'Added' : 'Adds'} ${plural(s.added, 'new account')}`];
  if (s.duplicatesSkipped > 0) parts.push(`${done ? 'skipped' : 'skips'} ${plural(s.duplicatesSkipped, 'duplicate')}`);
  if (s.countersAdvanced > 0)
    parts.push(`${done ? 'advanced' : 'advances'} ${plural(s.countersAdvanced, 'HOTP counter')}`);
  return `${parts.join(', ')}. Existing accounts ${done ? 'were' : 'are'} kept.`;
}
