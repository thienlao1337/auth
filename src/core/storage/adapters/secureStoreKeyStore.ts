/**
 * `KeyStore` backed by expo-secure-store:
 *   Android — value encrypted with an AES key held in the Android Keystore
 *             (TEE / StrongBox-backed where the device supports it).
 *   iOS     — Keychain item (kSecClassGenericPassword) with
 *             kSecAttrAccessibleWhenUnlockedThisDeviceOnly: unreadable while the
 *             device is locked, never migrated by iCloud/encrypted backups.
 *
 * ADR-4 option A: no `requireAuthentication`; the biometric gate is enforced by
 * the app before `openVault()` is called.
 */
import * as SecureStore from 'expo-secure-store';

import { base64ToBytes, bytesToBase64 } from '../../crypto/base64';
import type { KeyStore } from '../vaultStorage';

const VMK_ITEM = 'sentinelotp.vmk.v1';

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const secureStoreKeyStore: KeyStore = {
  async getKey() {
    const stored = await SecureStore.getItemAsync(VMK_ITEM, OPTIONS);
    if (stored === null) return null;
    try {
      return base64ToBytes(stored);
    } catch {
      // Surface as a malformed key (wrong length) so openVault reports KEY_INVALID.
      return new Uint8Array(0);
    }
  },
  async setKey(key) {
    await SecureStore.setItemAsync(VMK_ITEM, bytesToBase64(key), OPTIONS);
  },
  async deleteKey() {
    await SecureStore.deleteItemAsync(VMK_ITEM, OPTIONS);
  },
};
