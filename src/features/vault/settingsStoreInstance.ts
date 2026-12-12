/** Composition root for app settings on a real device. */
import { useStore } from 'zustand';

import { secureStoreSettings } from '@/core/storage/adapters/secureStoreSettings';

import { createSettingsStore, type SettingsState } from './settingsStore';

export const settingsStore = createSettingsStore(secureStoreSettings);

export function useSettings<T>(selector: (s: SettingsState) => T): T {
  return useStore(settingsStore, selector);
}
