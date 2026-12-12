import { describe, expect, it } from 'vitest';

import { BackupError, MIN_PBKDF2_ITERATIONS, encryptBackup } from '@/core/crypto/backupCrypto';
import { utf8Encode } from '@/core/crypto/utf8';
import {
  MemoryFs,
  MemoryKeyStore,
  makeAccount,
  makeHotpAccount,
  randomBytes,
  vaultOf,
} from '@/core/storage/__tests__/fakes';
import { openVault } from '@/core/storage/vaultStorage';

import { applyImport } from '../applyImport';
import { backupFileName, exportVaultBackup, readVaultBackup } from '../backupService';

const opts = { randomBytes, iterations: MIN_PBKDF2_ITERATIONS };
const PASSWORD = 'backup-password-123';

describe('exportVaultBackup / readVaultBackup', () => {
  it('moves a vault between two "devices" with independent VMKs', async () => {
    const accounts = [makeAccount({ issuer: 'GitHub' }), makeHotpAccount(5, { issuer: 'YubiKey' })];

    const deviceA = { keyStore: new MemoryKeyStore(), fs: new MemoryFs(), randomBytes };
    const sessionA = await openVault(deviceA);
    await sessionA.save(vaultOf(...accounts));

    const file = await exportVaultBackup(sessionA.data, PASSWORD, opts);

    const deviceB = { keyStore: new MemoryKeyStore(), fs: new MemoryFs(), randomBytes };
    const sessionB = await openVault(deviceB);
    const incoming = await readVaultBackup(file, PASSWORD);
    const { data } = applyImport(sessionB.data, incoming, 'merge', randomBytes);
    await sessionB.save(data);

    expect(sessionB.data.accounts).toEqual(accounts);
    expect(deviceA.keyStore.key).not.toEqual(deviceB.keyStore.key);
  });

  it('rejects a well-encrypted file whose payload is not a vault', async () => {
    const file = await encryptBackup(utf8Encode('{"schemaVersion":1,"accounts":[{"evil":true}]}'), PASSWORD, opts);
    await expect(readVaultBackup(file, PASSWORD)).rejects.toSatisfy(
      (e: unknown) => e instanceof BackupError && e.code === 'INVALID_CONTENTS',
    );
  });

  it('surfaces wrong passwords as a typed BackupError', async () => {
    const file = await exportVaultBackup(vaultOf(makeAccount()), PASSWORD, opts);
    await expect(readVaultBackup(file, 'not-the-password')).rejects.toSatisfy(
      (e: unknown) => e instanceof BackupError && e.code === 'WRONG_PASSWORD_OR_CORRUPTED',
    );
  });

  it('names files by date only (no account metadata leaks into filenames)', () => {
    expect(backupFileName(new Date(2026, 11, 2))).toBe('sentinelotp-2026-12-02.sentinel');
  });
});

describe('applyImport', () => {
  const github = makeAccount({ issuer: 'GitHub', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' });
  const aws = makeAccount({ issuer: 'AWS', secret: 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U' });

  it('overwrite replaces everything and reports what was removed', () => {
    const { data, summary } = applyImport(vaultOf(github), vaultOf(aws), 'overwrite', randomBytes);
    expect(data.accounts).toEqual([aws]);
    expect(summary).toEqual({ mode: 'overwrite', added: 1, duplicatesSkipped: 0, countersAdvanced: 0, removed: 1 });
  });

  it('merge adds new accounts and skips ones that generate identical codes (even if renamed)', () => {
    const renamedGithub = { ...github, id: 'f'.repeat(32), issuer: 'GitHub (work)' };
    const { data, summary } = applyImport(vaultOf(github), vaultOf(renamedGithub, aws), 'merge', randomBytes);
    expect(data.accounts.map((a) => a.issuer)).toEqual(['GitHub', 'AWS']);
    expect(summary).toMatchObject({ added: 1, duplicatesSkipped: 1, removed: 0 });
  });

  it('treats same secret with different parameters as a different account', () => {
    const github8 = { ...github, id: 'e'.repeat(32), digits: 8 as const };
    const { summary } = applyImport(vaultOf(github), vaultOf(github8), 'merge', randomBytes);
    expect(summary.added).toBe(1);
  });

  it('re-keys incoming accounts whose id collides with a different existing account', () => {
    const collider = { ...aws, id: github.id };
    const { data } = applyImport(vaultOf(github), vaultOf(collider), 'merge', randomBytes);
    expect(data.accounts).toHaveLength(2);
    expect(new Set(data.accounts.map((a) => a.id)).size).toBe(2);
    expect(data.accounts[0]).toEqual(github);
  });

  it('never moves an HOTP counter backwards, but advances it if the backup is ahead', () => {
    const hotp = makeHotpAccount(10, { secret: 'ONSWG4TFOQYTEMZUGU3DOOBZGA2TQNZW' });
    const behind = applyImport(vaultOf(hotp), vaultOf({ ...hotp, counter: 3 } as typeof hotp), 'merge', randomBytes);
    expect(behind.data.accounts[0]).toMatchObject({ counter: 10 });
    expect(behind.summary.duplicatesSkipped).toBe(1);

    const ahead = applyImport(vaultOf(hotp), vaultOf({ ...hotp, counter: 42 } as typeof hotp), 'merge', randomBytes);
    expect(ahead.data.accounts[0]).toMatchObject({ counter: 42 });
    expect(ahead.summary.countersAdvanced).toBe(1);
  });

  it('does not mutate its inputs', () => {
    const current = vaultOf(github);
    const snapshot = JSON.stringify(current);
    applyImport(current, vaultOf(aws), 'merge', randomBytes);
    expect(JSON.stringify(current)).toBe(snapshot);
  });
});
