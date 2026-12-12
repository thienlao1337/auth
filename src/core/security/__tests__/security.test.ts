import { describe, expect, it, vi } from 'vitest';

import { parseSettings, serializeSettings } from '../../storage/settingsStorage';
import { MAX_SUSPENSION_MS, shouldLockOnBackground, shouldLockOnResume } from '../autoLock';
import { mapDeviceAuthError, type DeviceAuthError } from '../biometricGate';
import { createEphemeralClipboard, type ClipboardPort } from '../clipboardGuard';

describe('auto-lock policy', () => {
  const at = (away: number, timeout: '30s' | '1m' | '5m' | 'immediate', suspended = false) =>
    shouldLockOnResume({ backgroundedAt: 1_000_000, resumedAt: 1_000_000 + away, timeout, suspended });

  it.each([
    ['30s', 29_999, false],
    ['30s', 30_000, true],
    ['1m', 59_000, false],
    ['1m', 60_000, true],
    ['5m', 299_999, false],
    ['5m', 300_000, true],
    ['immediate', 0, true],
  ] as const)('timeout %s, away %i ms → lock=%s', (timeout, away, expected) => {
    expect(at(away, timeout)).toBe(expected);
  });

  it('fails closed when the clock goes backwards', () => {
    expect(at(-5_000, '5m')).toBe(true);
  });

  it('system sheets suspend the lock, but only for a bounded time', () => {
    expect(at(60_000, 'immediate', true)).toBe(false);
    expect(at(MAX_SUSPENSION_MS + 1, 'immediate', true)).toBe(true);
  });

  it('"immediate" locks on the way out unless a system sheet is open', () => {
    expect(shouldLockOnBackground('immediate', false)).toBe(true);
    expect(shouldLockOnBackground('immediate', true)).toBe(false);
    expect(shouldLockOnBackground('30s', false)).toBe(false);
  });
});

describe('settings parsing', () => {
  it('round-trips and falls back to defaults on anything unexpected', () => {
    const custom = { autoLock: '5m', haptics: false, appearance: 'light' } as const;
    expect(parseSettings(serializeSettings(custom))).toEqual(custom);
    for (const raw of [null, '', 'nope', 'null', '{"autoLock":"1h"}', '{"autoLock":30}']) {
      expect(parseSettings(raw)).toEqual({ autoLock: '30s', haptics: true, appearance: 'dark' });
    }
    // Each field falls back independently.
    expect(parseSettings('{"autoLock":"1m","haptics":"yes","appearance":"neon"}')).toEqual({
      autoLock: '1m',
      haptics: true,
      appearance: 'dark',
    });
  });
});

describe('device auth error mapping', () => {
  it.each<[DeviceAuthError, string]>([
    ['user_cancel', 'cancelled'],
    ['system_cancel', 'cancelled'],
    ['app_cancel', 'cancelled'],
    ['lockout', 'lockout'],
    ['passcode_not_set', 'no-device-security'],
    ['not_enrolled', 'no-device-security'],
    ['not_available', 'unavailable'],
    ['authentication_failed', 'failed'],
    ['unknown', 'failed'],
  ])('%s → %s', (error, reason) => {
    expect(mapDeviceAuthError(error)).toBe(reason);
  });
});

function fakeClipboard() {
  let content = '';
  const port: ClipboardPort & { content: () => string; setOptions: unknown[] } = {
    setOptions: [],
    content: () => content,
    async setString(value, options) {
      content = value;
      port.setOptions.push(options);
    },
    getString: vi.fn(async () => content),
    async clear() {
      content = '';
    },
  };
  return {
    port,
    userCopies(value: string) {
      content = value;
    },
  };
}

function fakeScheduler() {
  const timers = new Map<number, { fn: () => void; at: number }>();
  let id = 0;
  let now = 0;
  return {
    now: () => now,
    scheduler: {
      setTimeout: (fn: () => void, ms: number) => {
        timers.set(++id, { fn, at: now + ms });
        return id;
      },
      clearTimeout: (h: unknown) => {
        timers.delete(h as number);
      },
    },
    /** Advance time; timers fire only if `foreground`. */
    advance(ms: number, foreground = true) {
      now += ms;
      if (!foreground) return;
      for (const [key, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(key);
          t.fn();
        }
      }
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('ephemeral clipboard — Android strategy (app-managed expiry)', () => {
  it('copies with a 30 s expiry and clears exactly at the deadline', async () => {
    const cb = fakeClipboard();
    const clock = fakeScheduler();
    const guard = createEphemeralClipboard({ clipboard: cb.port, osEnforcedExpiry: false, ...clock });
    await guard.copy('123456');
    expect(cb.port.content()).toBe('123456');
    clock.advance(29_999);
    await flush();
    expect(cb.port.content()).toBe('123456');
    clock.advance(1);
    await flush();
    expect(cb.port.content()).toBe('');
  });

  it("never clears the user's own later copy", async () => {
    const cb = fakeClipboard();
    const clock = fakeScheduler();
    const guard = createEphemeralClipboard({ clipboard: cb.port, osEnforcedExpiry: false, ...clock });
    await guard.copy('123456');
    cb.userCopies('my shopping list');
    clock.advance(30_000);
    await flush();
    expect(cb.port.content()).toBe('my shopping list');
  });

  it('a new copy restarts the timer', async () => {
    const cb = fakeClipboard();
    const clock = fakeScheduler();
    const guard = createEphemeralClipboard({ clipboard: cb.port, osEnforcedExpiry: false, ...clock });
    await guard.copy('111111');
    clock.advance(20_000);
    await guard.copy('222222');
    clock.advance(20_000);
    await flush();
    expect(cb.port.content()).toBe('222222');
    clock.advance(10_000);
    await flush();
    expect(cb.port.content()).toBe('');
  });

  it('clears on resume when the timer could not run in background', async () => {
    const cb = fakeClipboard();
    const clock = fakeScheduler();
    const guard = createEphemeralClipboard({ clipboard: cb.port, osEnforcedExpiry: false, ...clock });
    await guard.copy('123456');
    clock.advance(45_000, false); // backgrounded: timers frozen
    expect(cb.port.content()).toBe('123456');
    await guard.onResume();
    expect(cb.port.content()).toBe('');
  });

  it('retries on resume if the read was denied while backgrounded', async () => {
    const cb = fakeClipboard();
    const clock = fakeScheduler();
    const guard = createEphemeralClipboard({ clipboard: cb.port, osEnforcedExpiry: false, ...clock });
    await guard.copy('123456');
    vi.mocked(cb.port.getString).mockRejectedValueOnce(new Error('denied in background'));
    clock.advance(30_000);
    await flush();
    expect(cb.port.content()).toBe('123456');
    await guard.onResume();
    expect(cb.port.content()).toBe('');
  });
});

describe('ephemeral clipboard — iOS strategy (OS-enforced expiry)', () => {
  it('passes expiresAt = now + 30 s and never reads the pasteboard (no paste prompt)', async () => {
    const cb = fakeClipboard();
    const clock = fakeScheduler();
    clock.advance(1_000);
    const guard = createEphemeralClipboard({ clipboard: cb.port, osEnforcedExpiry: true, ...clock });
    await guard.copy('123456');
    expect(cb.port.setOptions).toEqual([{ expiresAt: new Date(31_000) }]);
    clock.advance(60_000);
    await guard.onResume();
    await flush();
    expect(cb.port.getString).not.toHaveBeenCalled();
  });
});
