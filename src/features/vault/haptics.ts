/**
 * Haptic feedback gated by the user's setting. Failures are ignored: haptics
 * are a nicety and must never break copying a code.
 */
import * as Haptics from 'expo-haptics';

import { settingsStore } from './settingsStoreInstance';

const enabled = () => settingsStore.getState().haptics;

export const haptics = {
  /** Code copied. */
  success() {
    if (enabled()) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  },
  /** A code is about to rotate (once per window). */
  tick() {
    if (enabled()) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft).catch(() => undefined);
  },
  selection() {
    if (enabled()) void Haptics.selectionAsync().catch(() => undefined);
  },
};
