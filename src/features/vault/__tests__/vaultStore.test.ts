import { beforeEach, describe, expect, it } from 'vitest';

import type { GateResult } from '@/core/security/biometricGate';
import { MemoryFs, MemoryKeyStore, makeAccount, randomBytes, vaultOf } from '@/core/storage/__tests__/fakes';
import { openVault, VaultError, type VaultDeps, type VaultSession } from '@/core/storage/vaultStorage';
import type { OtpAccountParams } from '@/core/crypto/types';

import { createVaultStore, type VaultStoreDeps } from '../vaultStore';

const github: OtpAccountParams = {
  type: 'totp',
  issuer: 'GitHub',
  accountName: 'octocat',
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
};

let vaultDeps: VaultDeps;
let gate: () => Promise<GateResult>;
let sessions: VaultSession[];

function makeStore(overrides: Partial<VaultStoreDeps> = {}) {
  return createVaultStore({
    authenticate: () => gate(),
    openVault: async () => {
      const s = await openVault(vaultDeps);
      sessions.push(s);
      return s;
    },
    randomBytes,
    now: () => 1_700_000_000_000,
    ...overrides,
  });
}

beforeEach(() => {
  vaultDeps = { keyStore: new MemoryKeyStore(), fs: new MemoryFs(), randomBytes };
  gate = async () => ({ ok: true });
  sessions = [];
});

describe('unlock / lock', () => {
  it('starts locked with no plaintext', () => {
    const s = makeStore().getState();
    expect(s.status).toBe('locked');
    expect(s.accounts).toEqual([]);
  });

  it('unlocks after a successful gate and loads accounts', async () => {
    const store = makeStore();
    await store.getState().unlock();
    await store.getState().addAccount(github);
    store.getState().lock();
    await store.getState().unlock();
    expect(store.getState().status).toBe('unlocked');
    expect(store.getState().accounts.map((a) => a.issuer)).toEqual(['GitHub']);
  });

  it('a cancelled prompt stays locked without an error message', async () => {
    gate = async () => ({ ok: false, reason: 'cancelled' });
    const store = makeStore();
    await store.getState().unlock();
    expect(store.getState()).toMatchObject({ status: 'locked', unlockError: null });
  });

  it('gate failures are surfaced and the vault is never opened', async () => {
    gate = async () => ({ ok: false, reason: 'no-device-security' });
    const store = makeStore();
    await store.getState().unlock();
    expect(store.getState().unlockError).toEqual({ kind: 'gate', reason: 'no-device-security' });
    expect(sessions).toHaveLength(0);
  });

  it('vault errors are surfaced with their code', async () => {
    const store = makeStore({
      openVault: async () => {
        throw new VaultError('KEY_MISSING', 'x');
      },
    });
    await store.getState().unlock();
    expect(store.getState().unlockError).toEqual({ kind: 'vault', code: 'KEY_MISSING' });
  });

  it('lock() wipes accounts and the pending draft, and closes the session (zeroes VMK)', async () => {
    const store = makeStore();
    await store.getState().unlock();
    await store.getState().addAccount(github);
    store.getState().setPendingDraft({ params: github, warnings: [] });
    store.getState().lock();
    expect(store.getState()).toMatchObject({ status: 'locked', accounts: [], pendingDraft: null, lockGeneration: 1 });
    expect(sessions[0]?.isOpen).toBe(false);
  });

  it('a lock() during an in-flight unlock wins: the late session is closed, never published', async () => {
    let releaseGate!: (r: GateResult) => void;
    gate = () => new Promise((r) => (releaseGate = r));
    const store = makeStore();
    const pending = store.getState().unlock();
    store.getState().lock(); // app backgrounded while the prompt was up
    releaseGate({ ok: true });
    await pending;
    expect(store.getState().status).toBe('locked');
    expect(sessions).toHaveLength(0);
  });

  it('a lock() while the vault file is being decrypted closes that session', async () => {
    let releaseOpen!: () => void;
    const store = makeStore({
      openVault: async () => {
        await new Promise<void>((r) => (releaseOpen = r));
        const s = await openVault(vaultDeps);
        sessions.push(s);
        return s;
      },
    });
    const pending = store.getState().unlock();
    await new Promise((r) => setTimeout(r, 0));
    store.getState().lock();
    releaseOpen();
    await pending;
    expect(store.getState().status).toBe('locked');
    expect(sessions[0]?.isOpen).toBe(false);
  });

  it('concurrent unlock() calls open only one session', async () => {
    const store = makeStore();
    await Promise.all([store.getState().unlock(), store.getState().unlock()]);
    expect(sessions).toHaveLength(1);
  });
});

describe('mutations', () => {
  async function unlocked() {
    const store = makeStore();
    await store.getState().unlock();
    return store;
  }

  it('addAccount persists before showing, assigns id/createdAt', async () => {
    const store = await unlocked();
    const result = await store.getState().addAccount(github);
    expect(result.ok).toBe(true);
    expect(store.getState().accounts[0]).toMatchObject({ ...github, createdAt: 1_700_000_000_000 });
    expect(store.getState().accounts[0]?.id).toMatch(/^[0-9a-f]{32}$/);
    expect(sessions[0]?.data.accounts).toHaveLength(1);
  });

  it('rejects duplicates (same secret & parameters, even with a different label)', async () => {
    const store = await unlocked();
    await store.getState().addAccount(github);
    const result = await store.getState().addAccount({ ...github, issuer: 'GitHub (copy)' });
    expect(result).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(store.getState().accounts).toHaveLength(1);
  });

  it('rename / remove / advance HOTP counter', async () => {
    const store = await unlocked();
    const totp = await store.getState().addAccount(github);
    const hotp = await store
      .getState()
      .addAccount({ ...github, type: 'hotp', counter: 4, secret: 'JBSWY3DPEHPK3PXP' } as OtpAccountParams);
    if (!totp.ok || !hotp.ok) throw new Error('setup');
    await store.getState().renameAccount(totp.account.id, '  GitHub Enterprise ', ' me ');
    await store.getState().advanceHotpCounter(hotp.account.id);
    expect(store.getState().accounts.map((a) => [a.issuer, a.accountName])).toEqual([
      ['GitHub Enterprise', 'me'],
      ['GitHub', 'octocat'],
    ]);
    expect(store.getState().accounts[1]).toMatchObject({ counter: 5 });
    await store.getState().removeAccount(totp.account.id);
    expect(store.getState().accounts).toHaveLength(1);
  });

  it('mutations while locked are rejected', async () => {
    const store = makeStore();
    await expect(store.getState().addAccount(github)).rejects.toMatchObject({ code: 'LOCKED' });
  });

  it('a failed save leaves the in-memory list unchanged', async () => {
    const store = await unlocked();
    (vaultDeps.fs as MemoryFs).crashAfter = 0;
    await expect(store.getState().addAccount(github)).rejects.toThrow('simulated crash');
    expect(store.getState().accounts).toEqual([]);
  });

  it('replaceVault persists a restored backup', async () => {
    const store = await unlocked();
    const restored = vaultOf(makeAccount(), makeAccount());
    await store.getState().replaceVault(restored);
    expect(store.getState().accounts).toEqual(restored.accounts);
  });
});

describe('pending draft & auto-lock suspension', () => {
  it('drafts can only be set while unlocked and are consumed once', async () => {
    const store = makeStore();
    store.getState().setPendingDraft({ params: github, warnings: [] });
    expect(store.getState().pendingDraft).toBeNull();
    await store.getState().unlock();
    store.getState().setPendingDraft({ params: github, warnings: [] });
    expect(store.getState().takePendingDraft()?.params).toEqual(github);
    expect(store.getState().takePendingDraft()).toBeNull();
  });

  it('suspensions are counted and release is idempotent', () => {
    const store = makeStore();
    const a = store.getState().suspendAutoLock();
    const b = store.getState().suspendAutoLock();
    expect(store.getState().autoLockSuspensions).toBe(2);
    a();
    a();
    expect(store.getState().autoLockSuspensions).toBe(1);
    b();
    expect(store.getState().autoLockSuspensions).toBe(0);
  });
});
