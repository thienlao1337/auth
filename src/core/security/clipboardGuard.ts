/**
 * Ephemeral clipboard for OTP codes.
 *
 * Platform strategy (all three flags exist in expo-clipboard SDK 58):
 *   iOS     — `expiresAt` makes UIPasteboard itself drop the item, even if the
 *             app is suspended, without us ever *reading* the pasteboard
 *             (a read would trigger iOS 16+'s "Allow Paste" prompt).
 *             `localOnly` keeps the code off Universal Clipboard.
 *   Android — `isSensitive` hides the code from the Android 13+ clipboard
 *             preview and keyboard suggestions. Expiry is done by us: a timer,
 *             plus a re-check on resume because timers don't run in background.
 *             We only clear if the clipboard *still holds our code*, so a
 *             user's later copy is never clobbered.
 *
 * Deliberately NOT cleared on vault lock: copying a code and switching to the
 * browser to paste it backgrounds the app, which (with "Immediate" auto-lock)
 * locks the vault. Clearing then would wipe the code before it is pasted.
 */
export const CLIPBOARD_CLEAR_MS = 30_000;

export interface ClipboardPort {
  setString(value: string, options: { expiresAt: Date }): Promise<void>;
  getString(): Promise<string>;
  clear(): Promise<void>;
}

export interface Scheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface EphemeralClipboard {
  copy(value: string): Promise<void>;
  /** Call on app resume (Android timers may not have fired while backgrounded). */
  onResume(): Promise<void>;
}

export interface EphemeralClipboardDeps {
  clipboard: ClipboardPort;
  /** iOS: the OS expires the item; we never read the pasteboard. */
  osEnforcedExpiry: boolean;
  scheduler: Scheduler;
  now: () => number;
  clearAfterMs?: number;
}

export function createEphemeralClipboard(deps: EphemeralClipboardDeps): EphemeralClipboard {
  const clearAfterMs = deps.clearAfterMs ?? CLIPBOARD_CLEAR_MS;
  let pending: { value: string; deadline: number } | null = null;
  let timer: unknown = null;

  const cancelTimer = () => {
    if (timer !== null) deps.scheduler.clearTimeout(timer);
    timer = null;
  };

  const clearIfOurs = async (): Promise<void> => {
    const entry = pending;
    if (entry === null) return;
    pending = null;
    cancelTimer();
    try {
      if ((await deps.clipboard.getString()) === entry.value) await deps.clipboard.clear();
    } catch {
      // Background clipboard access is denied on Android 10+; onResume retries.
      pending = entry;
    }
  };

  return {
    async copy(value) {
      cancelTimer();
      const deadline = deps.now() + clearAfterMs;
      await deps.clipboard.setString(value, { expiresAt: new Date(deadline) });
      if (deps.osEnforcedExpiry) {
        pending = null; // the OS owns expiry; keep no copy of the code in JS
        return;
      }
      pending = { value, deadline };
      timer = deps.scheduler.setTimeout(() => {
        timer = null;
        void clearIfOurs();
      }, clearAfterMs);
    },
    async onResume() {
      if (pending !== null && deps.now() >= pending.deadline) {
        await clearIfOurs();
      }
    },
  };
}
