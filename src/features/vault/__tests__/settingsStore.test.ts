import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, type SettingsPort } from '@/core/storage/settingsStorage';

import { createSettingsStore } from '../settingsStore';

class MemoryPort implements SettingsPort {
  value: string | null = null;
  failNext = false;
  log: string[] = [];
  async read() {
    return this.value;
  }
  async write(v: string) {
    await new Promise((r) => setTimeout(r, Math.random() * 5));
    if (this.failNext) {
      this.failNext = false;
      throw new Error('keychain unavailable');
    }
    this.value = v;
    this.log.push(v);
  }
}

describe('settings store', () => {
  it('loads defaults, then persisted values', async () => {
    const port = new MemoryPort();
    const store = createSettingsStore(port);
    await store.getState().load();
    expect(store.getState()).toMatchObject({ ...DEFAULT_SETTINGS, loaded: true });

    port.value = JSON.stringify({ autoLock: '5m', haptics: false, appearance: 'light' });
    await store.getState().load();
    expect(store.getState()).toMatchObject({ autoLock: '5m', haptics: false, appearance: 'light' });
  });

  it('applies updates immediately and persists them in call order', async () => {
    const port = new MemoryPort();
    const store = createSettingsStore(port);
    const a = store.getState().update({ autoLock: '1m' });
    expect(store.getState().autoLock).toBe('1m');
    const b = store.getState().update({ haptics: false });
    const c = store.getState().update({ autoLock: 'immediate' });
    await Promise.all([a, b, c]);
    expect(JSON.parse(port.value ?? '')).toEqual({ autoLock: 'immediate', haptics: false, appearance: 'dark' });
    expect(port.log).toHaveLength(3);
  });

  it('reverts to the stored value when a write fails', async () => {
    const port = new MemoryPort();
    const store = createSettingsStore(port);
    await store.getState().update({ appearance: 'light' });
    port.failNext = true;
    await store.getState().update({ appearance: 'system' });
    expect(store.getState().appearance).toBe('light');
  });
});
