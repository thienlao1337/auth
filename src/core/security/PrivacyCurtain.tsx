/**
 * Opaque shield rendered whenever the app is not `active`. Defense in depth
 * on top of FLAG_SECURE (Android) and the native app-switcher blur (iOS):
 * if either is unavailable, the last frame the OS snapshots is this view.
 */
import { StyleSheet, Text, View } from 'react-native';

import { makeStyles } from '@/ui/theme';

import { useAppState } from './useAppState';

export function PrivacyCurtain() {
  const styles = useStyles();
  const appState = useAppState();
  if (appState === 'active') return null;
  return (
    <View
      style={styles.curtain}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={styles.mark}>🛡</Text>
      <Text style={styles.name}>SentinelOTP</Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    curtain: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: c.bg,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      elevation: 1000,
    },
    mark: { fontSize: 48 },
    name: { color: c.textMuted, fontSize: 16, marginTop: 8, letterSpacing: 1 },
  }),
);
