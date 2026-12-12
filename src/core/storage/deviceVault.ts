/**
 * Composition root for the real device: wires the platform adapters into the
 * pure vault logic. Features import `deviceVaultDeps`; tests build their own deps.
 */
import { expoRandomBytes } from './adapters/expoRandom';
import { fileSystemVault } from './adapters/fileSystemVault';
import { secureStoreKeyStore } from './adapters/secureStoreKeyStore';
import type { VaultDeps } from './vaultStorage';

export const deviceVaultDeps: VaultDeps = {
  keyStore: secureStoreKeyStore,
  fs: fileSystemVault,
  randomBytes: expoRandomBytes,
};
