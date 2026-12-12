/**
 * In-memory vault state (Zustand, vanilla store so it is testable in Node).
 *
 * Invariants:
 *   - Decrypted accounts and the scanned-QR draft exist ONLY while
 *     `status === 'unlocked'`. `lock()` replaces them with empty values and
 *     closes the session (which zeroes the VMK).
 *   - A `lock()` that races an in-flight `unlock()` wins: the session opened
 *     by the stale unlock is closed immediately and never published.
 *   - Every mutation goes through `VaultSession.save()` (validate → encrypt →
 *     atomic write) *before* the in-memory list changes, so the UI never
 *     shows an account that isn't persisted.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

import type { RandomBytes } from '@/core/crypto/aead';
import type { OtpauthWarning } from '@/core/crypto/otpauthParser';
import type { OtpAccountParams } from '@/core/crypto/types';
import type { GateFailureReason, GateResult } from '@/core/security/biometricGate';
import { accountFingerprint, createAccountId, type VaultAccount, type VaultData } from '@/core/storage/vaultSchema';
import { VaultError, type VaultErrorCode, type VaultSession } from '@/core/storage/vaultStorage';

export type VaultStatus = 'locked' | 'unlocking' | 'unlocked';

export type UnlockError =
  | { kind: 'gate'; reason: Exclude<GateFailureReason, 'cancelled'> }
  | { kind: 'vault'; code: VaultErrorCode }
  | { kind: 'unexpected' };

/** A parsed-but-unsaved account (e.g. from a QR code), awaiting user confirmation. */
export interface PendingDraft {
  params: OtpAccountParams;
  warnings: OtpauthWarning[];
}

export type AddResult =
  { ok: true; account: VaultAccount } | { ok: false; reason: 'duplicate'; existing: VaultAccount };

export interface VaultState {
  status: VaultStatus;
  accounts: readonly VaultAccount[];
  unlockError: UnlockError | null;
  pendingDraft: PendingDraft | null;
  /** >0 while a system sheet we opened (camera permission, share sheet) is in front. */
  autoLockSuspensions: number;
  /** Incremented by every lock(). The lock screen auto-prompts once per generation (0 = cold start). */
  lockGeneration: number;

  unlock(): Promise<void>;
  lock(): void;
  addAccount(params: OtpAccountParams): Promise<AddResult>;
  removeAccount(id: string): Promise<void>;
  renameAccount(id: string, issuer: string, accountName: string): Promise<void>;
  /** HOTP: persist counter+1 *before* revealing the next code (no code reuse after a crash). */
  advanceHotpCounter(id: string): Promise<void>;
  /** Backup restore (Phase 4): persist a whole new vault. */
  replaceVault(data: VaultData): Promise<void>;
  setPendingDraft(draft: PendingDraft): void;
  takePendingDraft(): PendingDraft | null;
  /** Returns a release function. */
  suspendAutoLock(): () => void;
}

export interface VaultStoreDeps {
  authenticate(): Promise<GateResult>;
  openVault(): Promise<VaultSession>;
  randomBytes: RandomBytes;
  now(): number;
}

export type VaultStore = StoreApi<VaultState>;

export function createVaultStore(deps: VaultStoreDeps): VaultStore {
  let session: VaultSession | null = null;
  /** Bumped by every lock(); an unlock that started under an older epoch is void. */
  let epoch = 0;

  return createStore<VaultState>()((set, get) => {
    const requireSession = (): VaultSession => {
      if (session === null || !session.isOpen || get().status !== 'unlocked') {
        throw new VaultError('LOCKED', 'Vault is locked.');
      }
      return session;
    };

    const persist = async (next: VaultData): Promise<void> => {
      const s = requireSession();
      await s.save(next);
      // Re-check: a lock() during the write must not resurrect plaintext.
      if (session === s && get().status === 'unlocked') set({ accounts: s.data.accounts });
    };

    const mapAccounts = (fn: (a: VaultAccount) => VaultAccount): VaultData => ({
      schemaVersion: 1,
      accounts: get().accounts.map(fn),
    });

    return {
      status: 'locked',
      accounts: [],
      unlockError: null,
      pendingDraft: null,
      autoLockSuspensions: 0,
      lockGeneration: 0,

      async unlock() {
        if (get().status !== 'locked') return;
        const myEpoch = epoch;
        set({ status: 'unlocking', unlockError: null });

        let gate: GateResult;
        try {
          gate = await deps.authenticate();
        } catch {
          gate = { ok: false, reason: 'failed' };
        }
        if (epoch !== myEpoch) return;
        if (!gate.ok) {
          set({
            status: 'locked',
            unlockError: gate.reason === 'cancelled' ? null : { kind: 'gate', reason: gate.reason },
          });
          return;
        }

        let opened: VaultSession;
        try {
          opened = await deps.openVault();
        } catch (error) {
          if (epoch !== myEpoch) return;
          set({
            status: 'locked',
            unlockError: error instanceof VaultError ? { kind: 'vault', code: error.code } : { kind: 'unexpected' },
          });
          return;
        }
        if (epoch !== myEpoch) {
          opened.close();
          return;
        }
        session = opened;
        set({ status: 'unlocked', accounts: opened.data.accounts, unlockError: null });
      },

      lock() {
        epoch++;
        session?.close();
        session = null;
        set((s) => ({ status: 'locked', accounts: [], pendingDraft: null, lockGeneration: s.lockGeneration + 1 }));
      },

      async addAccount(params) {
        const fp = accountFingerprint(params);
        const existing = get().accounts.find((a) => accountFingerprint(a) === fp);
        if (existing !== undefined) return { ok: false, reason: 'duplicate', existing };

        const account: VaultAccount = { ...params, id: createAccountId(deps.randomBytes), createdAt: deps.now() };
        await persist({ schemaVersion: 1, accounts: [...get().accounts, account] });
        return { ok: true, account };
      },

      async removeAccount(id) {
        await persist({ schemaVersion: 1, accounts: get().accounts.filter((a) => a.id !== id) });
      },

      async renameAccount(id, issuer, accountName) {
        await persist(
          mapAccounts((a) => (a.id === id ? { ...a, issuer: issuer.trim(), accountName: accountName.trim() } : a)),
        );
      },

      async advanceHotpCounter(id) {
        await persist(mapAccounts((a) => (a.id === id && a.type === 'hotp' ? { ...a, counter: a.counter + 1 } : a)));
      },

      async replaceVault(data) {
        await persist(data);
      },

      setPendingDraft(draft) {
        if (get().status === 'unlocked') set({ pendingDraft: draft });
      },

      takePendingDraft() {
        const draft = get().pendingDraft;
        set({ pendingDraft: null });
        return draft;
      },

      suspendAutoLock() {
        set((s) => ({ autoLockSuspensions: s.autoLockSuspensions + 1 }));
        let released = false;
        return () => {
          if (released) return;
          released = true;
          set((s) => ({ autoLockSuspensions: Math.max(0, s.autoLockSuspensions - 1) }));
        };
      },
    };
  });
}
