import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GATE_MESSAGES } from '@/core/security/biometricGate';
import { useAppState } from '@/core/security/useAppState';
import { deviceVaultDeps } from '@/core/storage/deviceVault';
import { destroyVault } from '@/core/storage/vaultStorage';
import type { UnlockError } from '@/features/vault/vaultStore';
import { useVault, vaultStore } from '@/features/vault/vaultStoreInstance';
import { Banner } from '@/ui/Banner';
import { Button } from '@/ui/Button';
import { makeStyles, space } from '@/ui/theme';

function describe(error: UnlockError): { message: string; canReset: boolean } {
  if (error.kind === 'gate') return { message: GATE_MESSAGES[error.reason] ?? '', canReset: false };
  if (error.kind === 'unexpected')
    return {
      message: 'Something went wrong while opening the vault.',
      canReset: false,
    };
  switch (error.code) {
    case 'KEY_MISSING':
    case 'KEY_INVALID':
      return {
        message:
          "This device's secure storage no longer holds the vault key, so the vault can't be decrypted. Your accounts can only be recovered from a .sentinel backup.",
        canReset: true,
      };
    case 'TAMPERED':
      return {
        message: 'The vault file failed its integrity check: it was modified or damaged. Nothing was loaded.',
        canReset: true,
      };
    case 'CORRUPTED':
      return {
        message: 'The vault file is damaged and could not be read.',
        canReset: true,
      };
    case 'LOCKED':
      return { message: 'The vault is locked.', canReset: false };
  }
}

export default function LockScreen() {
  const styles = useStyles();
  const status = useVault((s) => s.status);
  const error = useVault((s) => s.unlockError);
  const generation = useVault((s) => s.lockGeneration);
  const appState = useAppState();
  const promptedGeneration = useRef<number | null>(null);
  const [resetting, setResetting] = useState(false);

  // Auto-prompt once per lock event, and only while in the foreground (iOS
  // refuses biometric prompts from inactive apps). After a cancel the user taps
  // "Unlock" — re-prompting on every foreground would trap them in a loop.
  useEffect(() => {
    if (appState !== 'active' || promptedGeneration.current === generation) return;
    promptedGeneration.current = generation;
    void vaultStore.getState().unlock();
  }, [appState, generation]);

  const details = error === null ? null : describe(error);

  const confirmReset = () => {
    Alert.alert(
      'Reset vault?',
      'This permanently deletes the encrypted vault on this device and creates a new, empty one. Accounts can only be recovered from a .sentinel backup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete and reset',
          style: 'destructive',
          onPress: async () => {
            setResetting(true);
            try {
              await destroyVault(deviceVaultDeps);
              await vaultStore.getState().unlock();
            } finally {
              setResetting(false);
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.center}>
        <Text style={styles.mark} accessibilityElementsHidden>
          🛡
        </Text>
        <Text style={styles.title}>SentinelOTP</Text>
        <Text style={styles.subtitle}>{status === 'unlocking' ? 'Verifying…' : 'Vault locked'}</Text>
      </View>
      <View style={styles.actions}>
        {details !== null && details.message !== '' ? (
          <Banner tone={details.canReset ? 'danger' : 'warning'}>{details.message}</Banner>
        ) : null}
        <Button title="Unlock" loading={status === 'unlocking'} onPress={() => void vaultStore.getState().unlock()} />
        {details?.canReset === true ? (
          <Button title="Reset vault…" variant="danger" loading={resetting} onPress={confirmReset} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg, padding: space.xl },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
    },
    mark: { fontSize: 56 },
    title: { color: c.text, fontSize: 28, fontWeight: '700' },
    subtitle: { color: c.textMuted, fontSize: 16 },
    actions: { gap: space.md },
  }),
);
