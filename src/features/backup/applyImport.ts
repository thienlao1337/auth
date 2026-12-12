/**
 * Merge / Overwrite semantics for restoring a backup into the current vault.
 * Pure function: the caller persists `result.data` via `VaultSession.save`.
 */
import type { RandomBytes } from '@/core/crypto/aead';
import {
  accountFingerprint as fingerprint,
  createAccountId,
  type VaultAccount,
  type VaultData,
} from '@/core/storage/vaultSchema';

export type ImportMode = 'merge' | 'overwrite';

export interface ImportSummary {
  mode: ImportMode;
  /** Accounts newly added to the vault. */
  added: number;
  /** Incoming accounts identical to one already present (same secret & parameters). */
  duplicatesSkipped: number;
  /** HOTP duplicates whose counter was advanced to the higher value. */
  countersAdvanced: number;
  /** Accounts removed from the vault (overwrite mode only). */
  removed: number;
}

export interface ImportResult {
  data: VaultData;
  summary: ImportSummary;
}

export function applyImport(
  current: VaultData,
  incoming: VaultData,
  mode: ImportMode,
  randomBytes: RandomBytes,
): ImportResult {
  if (mode === 'overwrite') {
    return {
      data: { schemaVersion: incoming.schemaVersion, accounts: [...incoming.accounts] },
      summary: {
        mode,
        added: incoming.accounts.length,
        duplicatesSkipped: 0,
        countersAdvanced: 0,
        removed: current.accounts.length,
      },
    };
  }

  const accounts = [...current.accounts];
  const byFingerprint = new Map<string, number>();
  accounts.forEach((a, i) => byFingerprint.set(fingerprint(a), i));
  const ids = new Set(accounts.map((a) => a.id));

  let added = 0;
  let duplicatesSkipped = 0;
  let countersAdvanced = 0;

  for (const account of incoming.accounts) {
    const existingIndex = byFingerprint.get(fingerprint(account));
    if (existingIndex !== undefined) {
      const existing = accounts[existingIndex] as VaultAccount;
      // HOTP: never move a counter backwards — that would re-issue codes the
      // server may have already accepted (replay window).
      if (existing.type === 'hotp' && account.type === 'hotp' && account.counter > existing.counter) {
        accounts[existingIndex] = { ...existing, counter: account.counter };
        countersAdvanced++;
      } else {
        duplicatesSkipped++;
      }
      continue;
    }

    let id = account.id;
    while (ids.has(id)) id = createAccountId(randomBytes);
    ids.add(id);

    const toAdd: VaultAccount = { ...account, id };
    byFingerprint.set(fingerprint(toAdd), accounts.length);
    accounts.push(toAdd);
    added++;
  }

  return {
    data: { schemaVersion: current.schemaVersion, accounts },
    summary: { mode, added, duplicatesSkipped, countersAdvanced, removed: 0 },
  };
}
