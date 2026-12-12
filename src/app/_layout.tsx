/**
 * Root: security shell around every route.
 *   - Vault routes are inside <Stack.Protected guard={unlocked}>. When the
 *     vault locks they are removed from the navigator (unmounted), so no
 *     screen holding plaintext stays alive behind the lock screen.
 *   - Screen-capture protection, auto-lock and the privacy curtain are
 *     mounted once here and therefore cover all screens.
 *   - Theme: dark by default; light / system are opt-in in Settings.
 */
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { useColorScheme, View } from 'react-native';

import { ephemeralClipboard } from '@/core/security/adapters/expoClipboard';
import { PrivacyCurtain } from '@/core/security/PrivacyCurtain';
import { useAutoLock } from '@/core/security/useAutoLock';
import { useSecureScreen } from '@/core/security/useSecureScreen';
import { sweepExportFiles } from '@/features/backup/adapters/backupFiles';
import { settingsStore, useSettings } from '@/features/vault/settingsStoreInstance';
import { useVault, vaultStore } from '@/features/vault/vaultStoreInstance';
import { palettes, ThemeProvider, type Palette } from '@/ui/theme';

function usePalette(): Palette {
  const appearance = useSettings((s) => s.appearance);
  const system = useColorScheme();
  if (appearance === 'system') return system === 'light' ? palettes.light : palettes.dark;
  return palettes[appearance];
}

export default function RootLayout() {
  const unlocked = useVault((s) => s.status === 'unlocked');
  const palette = usePalette();

  useSecureScreen();

  useEffect(() => {
    void settingsStore.getState().load();
    sweepExportFiles();
  }, []);

  useEffect(() => {
    // Root view background (visible during transitions and keyboard animations).
    void SystemUI.setBackgroundColorAsync(palette.bg).catch(() => undefined);
  }, [palette]);

  useAutoLock({
    getTimeout: () => settingsStore.getState().autoLock,
    isUnlocked: () => vaultStore.getState().status === 'unlocked',
    isSuspended: () => vaultStore.getState().autoLockSuspensions > 0,
    lock: () => vaultStore.getState().lock(),
    onResume: () => void ephemeralClipboard.onResume(),
  });

  const header = (title: string) => ({ headerShown: true, title });

  return (
    <ThemeProvider value={palette}>
      <View style={{ flex: 1, backgroundColor: palette.bg }}>
        <StatusBar style={palette.scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: palette.bg },
            headerStyle: { backgroundColor: palette.bg },
            headerTintColor: palette.text,
            headerShadowVisible: false,
          }}
        >
          <Stack.Protected guard={unlocked}>
            <Stack.Screen name="index" />
            <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen name="add" options={{ presentation: 'modal', ...header('Add account') }} />
            <Stack.Screen name="edit" options={{ presentation: 'modal', ...header('Edit account') }} />
            <Stack.Screen name="settings" options={header('Settings')} />
            <Stack.Screen name="backup-export" options={header('Export backup')} />
            <Stack.Screen name="backup-import" options={header('Import backup')} />
          </Stack.Protected>
          <Stack.Protected guard={!unlocked}>
            <Stack.Screen name="lock" options={{ animation: 'fade' }} />
          </Stack.Protected>
        </Stack>
        <PrivacyCurtain />
      </View>
    </ThemeProvider>
  );
}
