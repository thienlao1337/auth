/**
 * Import: pick file → inspect header → password → decrypt & validate →
 * preview Merge / Overwrite → apply. Nothing touches the vault until the
 * user confirms the previewed result.
 */
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { inspectBackup } from '@/core/crypto/backupCrypto';
import { deviceVaultDeps } from '@/core/storage/deviceVault';
import type { VaultData } from '@/core/storage/vaultSchema';
import { BackupFileTooLargeError, readPickedFile } from '@/features/backup/adapters/backupFiles';
import { applyImport, type ImportMode } from '@/features/backup/applyImport';
import { readVaultBackup } from '@/features/backup/backupService';
import { describeBackupError, describeImportSummary } from '@/features/backup/backupMessages';
import { useVault, vaultStore, withAutoLockSuspended } from '@/features/vault/vaultStoreInstance';
import { Banner } from '@/ui/Banner';
import { Button } from '@/ui/Button';
import { Segmented } from '@/ui/Segmented';
import { TextField } from '@/ui/TextField';
import { makeStyles, space } from '@/ui/theme';

type Step =
  | { kind: 'pick' }
  | { kind: 'password'; fileName: string; contents: string; iterations: number }
  | { kind: 'preview'; fileName: string; incoming: VaultData };

const MODES: readonly ImportMode[] = ['merge', 'overwrite'];
const MODE_LABELS: Readonly<Record<ImportMode, string>> = { merge: 'Merge', overwrite: 'Overwrite' };

export default function BackupImportScreen() {
  const styles = useStyles();
  const router = useRouter();
  const accounts = useVault((s) => s.accounts);
  const [step, setStep] = useState<Step>({ kind: 'pick' });
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<ImportMode>('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(
    () =>
      step.kind === 'preview'
        ? applyImport({ schemaVersion: 1, accounts: [...accounts] }, step.incoming, mode, deviceVaultDeps.randomBytes)
        : null,
    [step, accounts, mode],
  );

  const pickFile = async () => {
    setError(null);
    setBusy(true);
    try {
      const picked = await withAutoLockSuspended(() =>
        DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false }),
      );
      const asset = picked.canceled ? undefined : picked.assets[0];
      if (asset === undefined) return;
      const contents = await readPickedFile(asset.uri);
      const { iterations } = inspectBackup(contents);
      setStep({ kind: 'password', fileName: asset.name, contents, iterations });
    } catch (e) {
      setError(
        e instanceof BackupFileTooLargeError
          ? 'This file is too large to be a SentinelOTP backup.'
          : describeBackupError(e),
      );
    } finally {
      setBusy(false);
    }
  };

  const decrypt = async () => {
    if (step.kind !== 'password') return;
    setError(null);
    setBusy(true);
    try {
      const incoming = await readVaultBackup(step.contents, password);
      setPassword('');
      setMode(accounts.length === 0 ? 'overwrite' : 'merge');
      setStep({ kind: 'preview', fileName: step.fileName, incoming });
    } catch (e) {
      setError(describeBackupError(e));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (step.kind !== 'preview') return;
    setBusy(true);
    try {
      // Recompute against the vault as it is right now.
      const current = vaultStore.getState().accounts;
      const result = applyImport(
        { schemaVersion: 1, accounts: [...current] },
        step.incoming,
        mode,
        deviceVaultDeps.randomBytes,
      );
      await vaultStore.getState().replaceVault(result.data);
      Alert.alert('Backup imported', describeImportSummary(result.summary, 'done'));
      router.dismissTo('/');
    } catch {
      setError('Saving the vault failed. Your previous vault is unchanged.');
      setBusy(false);
    }
  };

  const confirmCommit = () => {
    if (mode === 'overwrite' && accounts.length > 0) {
      Alert.alert(
        'Replace your vault?',
        `All ${accounts.length} current account${accounts.length === 1 ? '' : 's'} will be deleted from this device and replaced by the backup. Accounts that are not in the backup cannot be recovered.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', style: 'destructive', onPress: () => void commit() },
        ],
      );
    } else {
      void commit();
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {step.kind === 'pick' ? (
          <>
            <Text style={styles.lead}>
              Choose a <Text style={styles.mono}>.sentinel</Text> backup file. You&apos;ll see exactly what changes
              before anything is imported.
            </Text>
            {error !== null ? <Banner tone="danger">{error}</Banner> : null}
            <Button title="Choose backup file" loading={busy} onPress={() => void pickFile()} />
          </>
        ) : null}

        {step.kind === 'password' ? (
          <>
            <Text style={styles.lead}>
              <Text style={styles.strong}>{step.fileName}</Text>
              {'\n'}Enter the password that was used to create this backup.
            </Text>
            <TextField
              label="Backup password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              textContentType="none"
              importantForAutofill="no"
              autoFocus
              returnKeyType="go"
              onSubmitEditing={() => void decrypt()}
              hint={`Protected with ${step.iterations.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} PBKDF2 iterations — unlocking takes a few seconds.`}
            />
            {error !== null ? <Banner tone="danger">{error}</Banner> : null}
            <View style={styles.actions}>
              <Button
                title={busy ? 'Decrypting…' : 'Decrypt'}
                loading={busy}
                disabled={password === ''}
                onPress={() => void decrypt()}
              />
              <Button
                title="Choose another file"
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  setPassword('');
                  setError(null);
                  setStep({ kind: 'pick' });
                }}
              />
            </View>
          </>
        ) : null}

        {step.kind === 'preview' && preview !== null ? (
          <>
            <Banner tone="success">
              {`Backup verified: ${step.incoming.accounts.length} account${step.incoming.accounts.length === 1 ? '' : 's'}, integrity check passed.`}
            </Banner>
            <Segmented<ImportMode>
              label="Import mode"
              options={MODES}
              value={mode}
              format={(m) => MODE_LABELS[m]}
              onChange={setMode}
            />
            <Text style={styles.lead}>{describeImportSummary(preview.summary)}</Text>
            {mode === 'overwrite' && accounts.length > 0 ? (
              <Banner tone="warning">
                Overwrite deletes accounts that are not in the backup. Use Merge unless you are restoring a known-good
                vault.
              </Banner>
            ) : null}
            {error !== null ? <Banner tone="danger">{error}</Banner> : null}
            <View style={styles.actions}>
              <Button
                title={mode === 'overwrite' ? 'Replace vault' : 'Import'}
                variant={mode === 'overwrite' && accounts.length > 0 ? 'danger' : 'primary'}
                loading={busy}
                disabled={mode === 'merge' && preview.summary.added === 0 && preview.summary.countersAdvanced === 0}
                onPress={confirmCommit}
              />
              <Button title="Cancel" variant="ghost" disabled={busy} onPress={() => router.back()} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
    lead: { color: c.text, fontSize: 15, lineHeight: 22 },
    strong: { fontWeight: '700' },
    mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
    actions: { gap: space.sm },
  }),
);
