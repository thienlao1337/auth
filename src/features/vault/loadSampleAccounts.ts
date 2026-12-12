/** Device wiring for Demo Mode (Settings and the empty vault both call this). */
import { deviceVaultDeps } from '@/core/storage/deviceVault';

import { mergeSampleAccounts } from './sampleAccounts';
import { vaultStore } from './vaultStoreInstance';

/** Merges the demo accounts into the unlocked vault; returns how many were added (0 if already present). */
export async function loadSampleAccounts(): Promise<number> {
  const { accounts } = vaultStore.getState();
  const result = mergeSampleAccounts(
    { schemaVersion: 1, accounts: [...accounts] },
    deviceVaultDeps.randomBytes,
    Date.now(),
  );
  if (result.summary.added > 0) await vaultStore.getState().replaceVault(result.data);
  return result.summary.added;
}
