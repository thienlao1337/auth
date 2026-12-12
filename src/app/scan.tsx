import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScanDebouncer, interpretScan } from '@/features/scanner/scanResult';
import { vaultStore, withAutoLockSuspended } from '@/features/vault/vaultStoreInstance';
import { Button } from '@/ui/Button';
import { makeStyles, radius, space } from '@/ui/theme';

const MESSAGES = {
  'not-otp': "That QR code isn't a 2FA setup code. Look for the code on the service's two-factor setup page.",
  'migration-unsupported':
    "This is a Google Authenticator export. Importing those isn't supported yet — add each account from its service instead.",
} as const;

export default function ScanScreen() {
  const styles = useStyles();
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState<string | null>(null);
  const debouncer = useRef(new ScanDebouncer()).current;

  const onScanned = useCallback(
    ({ data }: BarcodeScanningResult) => {
      if (!debouncer.accept(data, Date.now())) return;
      const outcome = interpretScan(data);
      if (outcome.kind === 'account') {
        // The draft (incl. secret) travels through the in-memory store, never
        // through route params: those end up in navigation state / deep links.
        vaultStore.getState().setPendingDraft(outcome.draft);
        router.replace({ pathname: '/add', params: { source: 'scan' } });
        return;
      }
      setMessage(outcome.kind === 'invalid' ? `Invalid 2FA code: ${outcome.error.message}` : MESSAGES[outcome.kind]);
      setTimeout(() => debouncer.release(Date.now()), 1_500);
    },
    [debouncer, router],
  );

  // The OS permission dialog backgrounds the app on Android; don't let
  // "Immediate" auto-lock fire because of a dialog we opened ourselves.
  const askPermission = () => void withAutoLockSuspended(requestPermission);
  const openSettings = () => void withAutoLockSuspended(() => Linking.openSettings());

  if (permission === null) return <View style={styles.screen} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.screen, styles.padded]}>
        <View style={styles.center}>
          <Text style={styles.title}>Camera access</Text>
          <Text style={styles.body}>
            SentinelOTP uses the camera only to read 2FA QR codes. Frames are processed on-device and never saved.
          </Text>
        </View>
        <View style={styles.actions}>
          {permission.canAskAgain ? (
            <Button title="Allow camera" onPress={askPermission} />
          ) : (
            <Button title="Open Settings" onPress={openSettings} />
          )}
          <Button title="Enter key manually" variant="secondary" onPress={() => router.replace('/add')} />
          <Button title="Cancel" variant="ghost" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.screen}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={onScanned}
      />
      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <Text style={styles.hint}>Point the camera at the QR code on the service&apos;s 2FA setup page</Text>
        <View style={styles.frame} accessibilityElementsHidden />
        <View style={styles.actions}>
          {message !== null ? (
            <Text accessibilityLiveRegion="polite" style={styles.message}>
              {message}
            </Text>
          ) : null}
          <Button title="Enter key manually" variant="secondary" onPress={() => router.replace('/add')} />
          <Button title="Cancel" variant="ghost" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    padded: { padding: space.xl },
    center: { flex: 1, justifyContent: 'center', gap: space.md },
    title: { color: c.text, fontSize: 24, fontWeight: '700' },
    body: { color: c.textMuted, fontSize: 16, lineHeight: 22 },
    overlay: { flex: 1, justifyContent: 'space-between', padding: space.xl },
    hint: {
      color: c.text,
      fontSize: 16,
      textAlign: 'center',
      backgroundColor: 'rgba(11,15,20,0.7)',
      padding: space.md,
      borderRadius: radius.md,
    },
    frame: {
      alignSelf: 'center',
      width: 260,
      height: 260,
      borderWidth: 3,
      borderColor: c.accent,
      borderRadius: radius.lg,
    },
    actions: { gap: space.sm },
    message: {
      color: c.warning,
      backgroundColor: 'rgba(11,15,20,0.85)',
      padding: space.md,
      borderRadius: radius.md,
      textAlign: 'center',
    },
  }),
);
