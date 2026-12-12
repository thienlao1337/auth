import { describe, expect, it } from 'vitest';

import { BackupError, type BackupErrorCode } from '@/core/crypto/backupCrypto';

import { describeBackupError, describeImportSummary } from '../backupMessages';

describe('describeBackupError', () => {
  const codes: BackupErrorCode[] = [
    'WEAK_PASSWORD',
    'FILE_TOO_LARGE',
    'NOT_A_BACKUP',
    'UNSUPPORTED_VERSION',
    'INVALID_PARAMETERS',
    'WRONG_PASSWORD_OR_CORRUPTED',
    'INVALID_CONTENTS',
  ];
  it.each(codes)('has copy for %s', (code) => {
    expect(describeBackupError(new BackupError(code, 'x')).length).toBeGreaterThan(10);
  });

  it('does not distinguish a wrong password from tampering (both fail the GCM tag)', () => {
    expect(describeBackupError(new BackupError('WRONG_PASSWORD_OR_CORRUPTED', ''))).toMatch(/password.*modified/);
  });

  it('never leaks unexpected error messages', () => {
    expect(describeBackupError(new Error('secret=JBSWY3DP'))).not.toContain('JBSW');
  });
});

describe('describeImportSummary', () => {
  it('describes merge and overwrite', () => {
    expect(
      describeImportSummary({ mode: 'merge', added: 1, duplicatesSkipped: 2, countersAdvanced: 1, removed: 0 }),
    ).toBe('Adds 1 new account, skips 2 duplicates, advances 1 HOTP counter. Existing accounts are kept.');
    expect(
      describeImportSummary({ mode: 'overwrite', added: 3, duplicatesSkipped: 0, countersAdvanced: 0, removed: 1 }),
    ).toBe('Replaces 1 current account with 3 accounts from the backup.');
    expect(
      describeImportSummary({ mode: 'merge', added: 2, duplicatesSkipped: 0, countersAdvanced: 0, removed: 0 }, 'done'),
    ).toBe('Added 2 new accounts. Existing accounts were kept.');
  });
});
