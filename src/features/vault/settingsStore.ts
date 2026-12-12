import { createStore } from 'zustand/vanilla';

import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  type AppSettings,
  type SettingsPort,
} from '@/core/storage/settingsStorage';

export interface SettingsState extends AppSettings {
  loaded: boolean;
  load(): Promise<void>;
  /** Applies immediately (UI stays responsive); writes are serialized; a failed write reloads the stored value. */
  update(patch: Partial<AppSettings>): Promise<void>;
}

export function createSettingsStore(port: SettingsPort) {
  let writes: Promise<void> = Promise.resolve();
  return createStore<SettingsState>()((set, get) => ({
    ...DEFAULT_SETTINGS,
    loaded: false,
    async load() {
      try {
        set({ ...parseSettings(await port.read()), loaded: true });
      } catch {
        set({ ...DEFAULT_SETTINGS, loaded: true });
      }
    },
    async update(patch) {
      set(patch);
      const snapshot = serializeSettings(get());
      const write = writes.then(() => port.write(snapshot));
      writes = write.catch(() => undefined);
      try {
        await write;
      } catch {
        await get().load();
      }
    },
  }));
}
