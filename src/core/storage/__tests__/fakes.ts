import type { RandomBytes } from '../../crypto/aead';
import type { VaultAccount, VaultData } from '../vaultSchema';
import type { KeyStore, VaultFileName, VaultFileSystem } from '../vaultStorage';

export const randomBytes: RandomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export class MemoryKeyStore implements KeyStore {
  key: Uint8Array | null = null;
  async getKey() {
    return this.key === null ? null : this.key.slice();
  }
  async setKey(key: Uint8Array) {
    this.key = key.slice();
  }
  async deleteKey() {
    this.key = null;
  }
}

/** In-memory FS that can simulate a crash at a chosen operation. */
export class MemoryFs implements VaultFileSystem {
  files = new Map<VaultFileName, string>();
  /** Throw (simulated power loss) on the Nth mutating operation from now. */
  crashAfter: number | null = null;
  /** If set, `replace` deletes the target, then crashes before renaming. */
  crashMidReplace = false;
  writes = 0;

  private tick() {
    if (this.crashAfter !== null && this.crashAfter-- <= 0) {
      this.crashAfter = null;
      throw new Error('simulated crash');
    }
  }
  async read(name: VaultFileName) {
    return this.files.get(name) ?? null;
  }
  async write(name: VaultFileName, contents: string) {
    this.tick();
    this.writes++;
    this.files.set(name, contents);
  }
  async replace(from: VaultFileName, to: VaultFileName) {
    this.tick();
    const value = this.files.get(from);
    if (value === undefined) throw new Error(`ENOENT ${from}`);
    this.files.delete(to);
    if (this.crashMidReplace) {
      this.crashMidReplace = false;
      throw new Error('simulated crash mid-replace');
    }
    this.files.set(to, value);
    this.files.delete(from);
  }
  async remove(name: VaultFileName) {
    this.files.delete(name);
  }
}

let seq = 0;
export function makeAccount(overrides: Partial<VaultAccount> = {}): VaultAccount {
  seq++;
  return {
    id: seq.toString(16).padStart(32, '0'),
    createdAt: 1_700_000_000_000 + seq,
    type: 'totp',
    issuer: `Issuer ${seq}`,
    accountName: `user${seq}@example.com`,
    secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    ...overrides,
  } as VaultAccount;
}

export function makeHotpAccount(counter: number, overrides: Partial<VaultAccount> = {}): VaultAccount {
  const { period: _period, ...base } = makeAccount(overrides) as VaultAccount & { period?: number };
  return { ...base, type: 'hotp', counter } as VaultAccount;
}

export function vaultOf(...accounts: VaultAccount[]): VaultData {
  return { schemaVersion: 1, accounts };
}
