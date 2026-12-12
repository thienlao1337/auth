/**
 * Composition root for the vault store on a real device.
 */
import { useStore } from 'zustand';

import { authenticateWithDevice } from '@/core/security/adapters/deviceAuthGate';
import { deviceVaultDeps } from '@/core/storage/deviceVault';
import { openVault } from '@/core/storage/vaultStorage';

import { createVaultStore, type VaultState } from './vaultStore';

export const vaultStore = createVaultStore({
  authenticate: () => authenticateWithDevice('Unlock SentinelOTP'),
  openVault: () => openVault(deviceVaultDeps),
  randomBytes: deviceVaultDeps.randomBytes,
  now: Date.now,
});

/** Select a slice of vault state. Selectors must return stable values (primitives or existing references). */
export function useVault<T>(selector: (state: VaultState) => T): T {
  return useStore(vaultStore, selector);
}

/** Run `task` with auto-lock suspended (system permission dialogs, share sheets, pickers). */
export async function withAutoLockSuspended<T>(task: () => Promise<T>): Promise<T> {
  const release = vaultStore.getState().suspendAutoLock();
  try {
    return await task();
  } finally {
    release();
  }
}
