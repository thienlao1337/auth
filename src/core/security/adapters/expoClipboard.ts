import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';

import { createEphemeralClipboard, type ClipboardPort } from '../clipboardGuard';

const port: ClipboardPort = {
  async setString(value, { expiresAt }) {
    await Clipboard.setStringAsync(value, {
      android: { isSensitive: true },
      ios: { localOnly: true, expiresAt },
    });
  },
  getString: () => Clipboard.getStringAsync(),
  async clear() {
    await Clipboard.setStringAsync('');
  },
};

export const ephemeralClipboard = createEphemeralClipboard({
  clipboard: port,
  osEnforcedExpiry: Platform.OS === 'ios',
  scheduler: {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  },
  now: Date.now,
});
