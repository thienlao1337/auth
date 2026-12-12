import { beforeEach, describe, expect, it } from 'vitest';

import { base64ToBytes, bytesToBase64 } from '../../crypto/base64';
import { EMPTY_VAULT } from '../vaultSchema';
import {
  VaultError,
  destroyVault,
  openVault,
  openVaultEnvelope,
  probeVault,
  type VaultDeps,
  type VaultErrorCode,
} from '../vaultStorage';
import { MemoryFs, MemoryKeyStore, makeAccount, randomBytes, vaultOf } from './fakes';

let keyStore: MemoryKeyStore;
let fs: MemoryFs;
let deps: VaultDeps;

beforeEach(() => {
  keyStore = new MemoryKeyStore();
  fs = new MemoryFs();
  deps = { keyStore, fs, randomBytes };
});

async function expectVaultError(promise: Promise<unknown>, code: VaultErrorCode) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof VaultError && e.code === code);
}

describe('first launch', () => {
  it('creates a 256-bit VMK and an encrypted empty vault', async () => {
    const session = await openVault(deps);
    expect(session.status).toBe('created');
    expect(session.data).toEqual(EMPTY_VAULT);
    expect(keyStore.key).toHaveLength(32);
    const file = JSON.parse(fs.files.get('vault') as string);
    expect(file).toMatchObject({ format: 'sentinelotp-vault', version: 1, cipher: 'AES-256-GCM' });
  });

  it('rotates a stale VMK left behind by an iOS reinstall', async () => {
    keyStore.key = new Uint8Array(32).fill(7);
    const session = await openVault(deps);
    expect(session.status).toBe('created-rotated-stale-key');
    expect(keyStore.key).not.toEqual(new Uint8Array(32).fill(7));
  });
});

describe('persistence', () => {
  it('saves and reopens accounts; ciphertext contains no plaintext', async () => {
    const account = makeAccount({ issuer: 'GitHub', accountName: 'octocat' });
    const session = await openVault(deps);
    await session.save(vaultOf(account));
    session.close();

    const raw = fs.files.get('vault') as string;
    expect(raw).not.toContain('GitHub');
    expect(raw).not.toContain('octocat');
    expect(raw).not.toContain(account.secret);

    const reopened = await openVault(deps);
    expect(reopened.status).toBe('opened');
    expect(reopened.data).toEqual(vaultOf(account));
  });

  it('uses a fresh IV on every write', async () => {
    const session = await openVault(deps);
    const ivs = new Set<string>();
    for (let i = 0; i < 20; i++) {
      await session.save(vaultOf(makeAccount()));
      ivs.add(JSON.parse(fs.files.get('vault') as string).iv);
    }
    expect(ivs.size).toBe(20);
  });

  it('serializes concurrent saves in call order (last write wins)', async () => {
    const session = await openVault(deps);
    const a = vaultOf(makeAccount());
    const b = vaultOf(makeAccount(), makeAccount());
    await Promise.all([session.save(a), session.save(b)]);
    session.close();
    expect((await openVault(deps)).data).toEqual(b);
  });

  it('rejects invalid data instead of persisting it', async () => {
    const session = await openVault(deps);
    const bad = vaultOf(makeAccount({ digits: 7 as never }));
    await expect(session.save(bad)).rejects.toThrow();
    expect(session.data).toEqual(EMPTY_VAULT);
  });
});

describe('locking', () => {
  it('close() zeroes the VMK and blocks further saves', async () => {
    const session = await openVault(deps);
    session.close();
    expect(session.isOpen).toBe(false);
    await expectVaultError(session.save(EMPTY_VAULT), 'LOCKED');
    session.close(); // idempotent
  });

  it('a save queued before close() is rejected, not written with a zeroed key', async () => {
    const session = await openVault(deps);
    const before = fs.files.get('vault');
    const pending = session.save(vaultOf(makeAccount()));
    session.close();
    await expectVaultError(pending, 'LOCKED');
    expect(fs.files.get('vault')).toBe(before);
  });
});

describe('tampering & key loss', () => {
  async function seeded() {
    const session = await openVault(deps);
    await session.save(vaultOf(makeAccount()));
    session.close();
  }

  it('detects a modified vault file (TAMPERED)', async () => {
    await seeded();
    const env = JSON.parse(fs.files.get('vault') as string);
    const bytes = base64ToBytes(env.ciphertext);
    bytes[0] = (bytes[0] as number) ^ 1;
    env.ciphertext = bytesToBase64(bytes);
    fs.files.set('vault', JSON.stringify(env));
    await expectVaultError(openVault(deps), 'TAMPERED');
  });

  it('detects a vault encrypted under a different key (TAMPERED)', async () => {
    await seeded();
    keyStore.key = randomBytes(32);
    await expectVaultError(openVault(deps), 'TAMPERED');
  });

  it('reports a garbage file as CORRUPTED', async () => {
    await seeded();
    fs.files.set('vault', '{"format":"sentinelotp-vault"');
    await expectVaultError(openVault(deps), 'CORRUPTED');
  });

  it('reports KEY_MISSING and leaves the ciphertext untouched', async () => {
    await seeded();
    const before = fs.files.get('vault');
    keyStore.key = null;
    await expectVaultError(openVault(deps), 'KEY_MISSING');
    expect(fs.files.get('vault')).toBe(before);
    expect(keyStore.key).toBeNull();
  });

  it('reports a malformed stored key as KEY_INVALID', async () => {
    await seeded();
    keyStore.key = new Uint8Array(16);
    await expectVaultError(openVault(deps), 'KEY_INVALID');
  });

  it('destroyVault() removes file and key so the next open starts fresh', async () => {
    await seeded();
    keyStore.key = null;
    await destroyVault(deps);
    expect(await probeVault(deps)).toEqual({ hasFile: false, hasKey: false });
    expect((await openVault(deps)).status).toBe('created');
  });
});

describe('crash safety (atomic write protocol)', () => {
  it('crash while writing the temp file keeps the previous vault', async () => {
    const session = await openVault(deps);
    const v1 = vaultOf(makeAccount());
    await session.save(v1);
    fs.crashAfter = 0; // the next write throws before anything changes
    await expect(session.save(vaultOf(makeAccount(), makeAccount()))).rejects.toThrow('simulated crash');
    fs.files.set('vault.tmp', '{"partial'); // what a torn write would leave
    session.close();

    const reopened = await openVault(deps);
    expect(reopened.data).toEqual(v1);
    expect(fs.files.has('vault.tmp')).toBe(false);
  });

  it('crash after the old file was removed but before the rename recovers the new version', async () => {
    const session = await openVault(deps);
    await session.save(vaultOf(makeAccount()));
    const v2 = vaultOf(makeAccount(), makeAccount());
    fs.crashMidReplace = true;
    await expect(session.save(v2)).rejects.toThrow('mid-replace');
    expect(fs.files.has('vault')).toBe(false);
    session.close();

    const reopened = await openVault(deps);
    expect(reopened.status).toBe('opened-recovered');
    expect(reopened.data).toEqual(v2);
    expect(fs.files.has('vault.tmp')).toBe(false);
  });

  it('crash between storing the new key and writing the first vault self-heals', async () => {
    fs.crashAfter = 0;
    await expect(openVault(deps)).rejects.toThrow('simulated crash');
    expect(keyStore.key).not.toBeNull();
    expect(fs.files.has('vault')).toBe(false);
    expect((await openVault(deps)).status).toBe('created-rotated-stale-key');
  });
});

describe('openVaultEnvelope', () => {
  it('is usable on its own for verifying a file against a key', async () => {
    const session = await openVault(deps);
    await session.save(vaultOf(makeAccount()));
    expect(openVaultEnvelope(fs.files.get('vault') as string, keyStore.key as Uint8Array).accounts).toHaveLength(1);
  });
});
