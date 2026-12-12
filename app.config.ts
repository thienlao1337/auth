/**
 * Dynamic layer over app.json.
 *
 * Release builds (`SENTINEL_RELEASE=1`, set in the EAS production profile) have
 * NO network permission: Android itself then guarantees the app can't send
 * anything anywhere, which is a stronger claim than "we have no backend".
 * Development builds keep INTERNET (Metro bundler) and SYSTEM_ALERT_WINDOW
 * (dev overlays).
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

const ALWAYS_BLOCKED = [
  // Vault and backups live in app-private storage or go through the system
  // share sheet / document picker; legacy shared-storage access is never needed.
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  // Added by expo-screen-capture for its screenshot *listener*, which we don't
  // use (we block capture instead). The module only checks this permission,
  // so removing it is safe — and a 2FA vault has no business reading photos.
  'android.permission.READ_MEDIA_IMAGES',
];

const RELEASE_BLOCKED = ['android.permission.INTERNET', 'android.permission.SYSTEM_ALERT_WINDOW'];

export default ({ config }: ConfigContext): ExpoConfig => {
  const release = process.env.SENTINEL_RELEASE === '1';
  return {
    ...config,
    name: config.name ?? 'SentinelOTP',
    slug: config.slug ?? 'sentinel-otp',
    android: {
      ...config.android,
      blockedPermissions: [...ALWAYS_BLOCKED, ...(release ? RELEASE_BLOCKED : [])],
    },
  };
};
