/**
 * App-wide screen-capture protection. Mounted once in the root layout so it
 * covers every screen (every screen in this app shows or edits secrets).
 *
 *   Android — FLAG_SECURE: blocks screenshots and recording, blanks the
 *             Recents thumbnail, hides the window from non-secure displays.
 *   iOS     — screenshot/recording prevention (iOS 13+), plus the native
 *             app-switcher blur, applied *before* the OS takes its snapshot
 *             (a JS-rendered curtain can lose that race).
 *
 * `EXPO_PUBLIC_ALLOW_SCREENSHOTS=1` disables this in DEVELOPMENT builds only,
 * for recording portfolio demos. `__DEV__` is false in release builds, so the
 * flag cannot weaken a shipped app.
 */
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect } from 'react';
import { Platform } from 'react-native';

const CAPTURE_KEY = 'sentinelotp-root';

export const SCREENSHOTS_ALLOWED = __DEV__ && process.env.EXPO_PUBLIC_ALLOW_SCREENSHOTS === '1';

export function useSecureScreen(): void {
  useEffect(() => {
    if (SCREENSHOTS_ALLOWED) return;
    void ScreenCapture.preventScreenCaptureAsync(CAPTURE_KEY);
    if (Platform.OS === 'ios') void ScreenCapture.enableAppSwitcherProtectionAsync(1);
    return () => {
      void ScreenCapture.allowScreenCaptureAsync(CAPTURE_KEY);
      if (Platform.OS === 'ios') void ScreenCapture.disableAppSwitcherProtectionAsync();
    };
  }, []);
}
