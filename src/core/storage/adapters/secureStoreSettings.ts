import * as SecureStore from 'expo-secure-store';

import type { SettingsPort } from '../settingsStorage';

const SETTINGS_ITEM = 'sentinelotp.settings.v1';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Settings are not secret, but SecureStore keeps them tamper-resistant and avoids another file. */
export const secureStoreSettings: SettingsPort = {
  read: () => SecureStore.getItemAsync(SETTINGS_ITEM, OPTIONS),
  write: (value) => SecureStore.setItemAsync(SETTINGS_ITEM, value, OPTIONS),
};
