/**
 * Export: password → PBKDF2 + AES-256-GCM in JS → temp file → share sheet → delete.
 *
 * The plaintext vault never touches disk; only the encrypted envelope is
 * written, and only for as long as the share sheet needs it.
 */
import * as Sharing from 'expo-sharing';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BACKUP_MIME_TYPE, DEFAULT_PBKDF2_ITERATIONS } from '@/core/crypto/backupCrypto';
import { deviceVaultDeps } from '@/core/storage/deviceVault';
import { deleteQuietly, writeExportFile } from '@/features/backup/adapters/backupFiles';
import { backupFileName, exportVaultBackup } from '@/features/backup/backupService';
import { describeBackupError } from '@/features/backup/backupMessages';
import { assessPassword } from '@/features/backup/passwordStrength';
import { vaultStore, useVault, withAutoLockSuspended } from '@/features/vault/vaultStoreInstance';
import { Banner } from '@/ui/Banner';
import { Button } from '@/ui/Button';
import { StrengthMeter } from '@/ui/StrengthMeter';
import { TextField } from '@/ui/TextField';
import { makeStyles, space } from '@/ui/theme';

/** Keep passwords out of autofill, suggestions and keyboard learning. */
const PASSWORD_INPUT = {
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'off',
  spellCheck: false,
  textContentType: 'none',
  importantForAutofill: 'no',
} as const;

type Result = { kind: 'done'; fileName: string; deriveMs: number } | { kind: 'error'; message: string } | null;

export default function BackupExportScreen() {
  const styles = useStyles();
  const accountCount = useVault((s) => s.accounts.length);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState<'encrypting' | 'sharing' | null>(null);
  const [result, setResult] = useState<Result>(null);

  const strength = useMemo(() => assessPassword(password), [password]);
  const mismatch = confirm !== '' && confirm !== password;
  const canExport = accountCount > 0 && strength.acceptable && confirm === password && busy === null;

  const onExport = async () => {
    setResult(null);
    setBusy('encrypting');
    try {
      if (!(await Sharing.isAvailableAsync())) {
        setResult({ kind: 'error', message: 'Sharing is not available on this device.' });
        return;
      }
      const { accounts } = vaultStore.getState();
      const started = Date.now();
      const contents = await exportVaultBackup({ schemaVersion: 1, accounts: [...accounts] }, password, {
        randomBytes: deviceVaultDeps.randomBytes,
      });
      const deriveMs = Date.now() - started;

      const fileName = backupFileName(new Date());
      const file = await writeExportFile(fileName, contents);
      setBusy('sharing');
      try {
        await withAutoLockSuspended(() =>
          Sharing.shareAsync(file.uri, {
            mimeType: BACKUP_MIME_TYPE,
            UTI: 'public.json',
            dialogTitle: 'Save your SentinelOTP backup',
          }),
        );
      } finally {
        deleteQuietly(file);
      }
      setPassword('');
      setConfirm('');
      setResult({ kind: 'done', fileName, deriveMs });
    } catch (error) {
      setResult({ kind: 'error', message: describeBackupError(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.lead}>
          Your {accountCount} account{accountCount === 1 ? '' : 's'} will be encrypted with this password before the
          file is created. Store the file anywhere — it is useless without the password.
        </Text>
        <Banner tone="warning">
          There is no password recovery. If you forget it, this backup cannot be opened by anyone, including you.
        </Banner>

        <TextField
          label="Backup password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!reveal}
          {...PASSWORD_INPUT}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={reveal ? 'Hide password' : 'Show password'}
              onPress={() => setReveal((r) => !r)}
              hitSlop={10}
            >
              <Text style={styles.toggle}>{reveal ? 'Hide' : 'Show'}</Text>
            </Pressable>
          }
        />
        {password !== '' ? (
          <StrengthMeter score={strength.score} label={strength.label} feedback={strength.feedback} />
        ) : null}
        <TextField
          label="Confirm password"
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry={!reveal}
          {...PASSWORD_INPUT}
          error={mismatch ? 'Passwords do not match.' : undefined}
        />

        {result?.kind === 'error' ? <Banner tone="danger">{result.message}</Banner> : null}
        {result?.kind === 'done' ? (
          <Banner tone="success">
            {`${result.fileName} was handed to the share sheet and removed from app storage. Key derivation (${DEFAULT_PBKDF2_ITERATIONS.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} PBKDF2 iterations) took ${result.deriveMs} ms on this device.`}
          </Banner>
        ) : null}

        <View style={styles.actions}>
          <Button
            title={busy === 'encrypting' ? 'Encrypting…' : busy === 'sharing' ? 'Sharing…' : 'Encrypt & share'}
            loading={busy !== null}
            disabled={!canExport}
            onPress={() => void onExport()}
          />
          <Text style={styles.note}>
            PBKDF2-SHA256 · random 16-byte salt · AES-256-GCM with a fresh 96-bit IV. Encryption runs on this device and
            can take a few seconds.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
    lead: { color: c.text, fontSize: 15, lineHeight: 22 },
    toggle: { color: c.accent, fontWeight: '600', paddingLeft: space.sm },
    actions: { gap: space.md, marginTop: space.sm },
    note: { color: c.textMuted, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  }),
);
