/**
 * `VaultFileSystem` backed by expo-file-system's `File` API, rooted in the
 * app's private document directory (sandboxed; not visible to other apps and
 * not exposed in the iOS Files app — `enableFileSharing` stays off).
 */
import { File, Paths } from 'expo-file-system';

import type { VaultFileName, VaultFileSystem } from '../vaultStorage';

const FILE_NAMES: Readonly<Record<VaultFileName, string>> = {
  vault: 'vault.v1.json',
  'vault.tmp': 'vault.v1.json.tmp',
};

// Fresh instances per call: `File#move` mutates the instance's uri.
const fileFor = (name: VaultFileName): File => new File(Paths.document, FILE_NAMES[name]);

export const fileSystemVault: VaultFileSystem = {
  async read(name) {
    const file = fileFor(name);
    return file.exists ? file.text() : null;
  },
  async write(name, contents) {
    const file = fileFor(name);
    if (file.exists) file.delete();
    file.create();
    await file.write(contents);
  },
  async replace(from, to) {
    await fileFor(from).move(fileFor(to), { overwrite: true });
  },
  async remove(name) {
    const file = fileFor(name);
    if (file.exists) file.delete();
  },
};
