/**
 * Edit an account's labels, or delete it. The secret is never shown here:
 * there is deliberately no "reveal secret" path in the UI.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { stripUnsafeDisplayChars } from '@/core/crypto/otpauthParser';
import { MAX_TEXT_LENGTH } from '@/core/storage/vaultSchema';
import { useVault, vaultStore } from '@/features/vault/vaultStoreInstance';
import { Button } from '@/ui/Button';
import { ListRow, Section } from '@/ui/Section';
import { TextField } from '@/ui/TextField';
import { makeStyles, space } from '@/ui/theme';

export default function EditAccountScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const account = useVault((s) => s.accounts.find((a) => a.id === id));

  const [issuer, setIssuer] = useState(account?.issuer ?? '');
  const [accountName, setAccountName] = useState(account?.accountName ?? '');
  const [busy, setBusy] = useState(false);

  if (account === undefined) {
    return (
      <View style={[styles.screen, styles.missing]}>
        <Text style={styles.lead}>This account no longer exists.</Text>
        <Button title="Back" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  const cleanIssuer = stripUnsafeDisplayChars(issuer).trim();
  const cleanAccount = stripUnsafeDisplayChars(accountName).trim();
  const empty = cleanIssuer === '' && cleanAccount === '';
  const changed = cleanIssuer !== account.issuer || cleanAccount !== account.accountName;
  const title = account.issuer !== '' ? account.issuer : account.accountName;

  const save = async () => {
    setBusy(true);
    try {
      await vaultStore.getState().renameAccount(account.id, cleanIssuer, cleanAccount);
      router.back();
    } catch {
      setBusy(false);
      Alert.alert('Could not save', 'Saving the vault failed. Please try again.');
    }
  };

  const confirmDelete = () =>
    Alert.alert(
      `Delete ${title}?`,
      'Turn off two-factor authentication for this account on the service first, or make sure you have a backup or recovery codes. Without them you may be locked out.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            vaultStore
              .getState()
              .removeAccount(account.id)
              .then(() => router.back())
              .catch(() => {
                setBusy(false);
                Alert.alert('Could not delete', 'Saving the vault failed. Please try again.');
              });
          },
        },
      ],
    );

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField
          label="Issuer"
          value={issuer}
          onChangeText={setIssuer}
          maxLength={MAX_TEXT_LENGTH}
          autoCorrect={false}
          placeholder="e.g. GitHub"
        />
        <TextField
          label="Account"
          value={accountName}
          onChangeText={setAccountName}
          maxLength={MAX_TEXT_LENGTH}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="e.g. you@example.com"
          error={empty ? 'Enter an issuer or an account name.' : undefined}
        />
        <Button title="Save" loading={busy} disabled={!changed || empty} onPress={() => void save()} />

        <Section
          title="Details"
          footer="Algorithm, digits and period are fixed by the service that issued the secret and cannot be edited."
        >
          <ListRow label="Type" value={account.type === 'totp' ? 'Time-based (TOTP)' : 'Counter-based (HOTP)'} />
          <ListRow label="Algorithm" value={account.algorithm.replace('SHA', 'SHA-')} />
          <ListRow label="Digits" value={String(account.digits)} />
          {account.type === 'totp' ? (
            <ListRow label="Period" value={`${account.period} s`} />
          ) : (
            <ListRow label="Counter" value={String(account.counter)} />
          )}
          <ListRow label="Added" value={new Date(account.createdAt).toISOString().slice(0, 10)} />
        </Section>

        <Button title="Delete account" variant="danger" disabled={busy} onPress={confirmDelete} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
    missing: { alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
    lead: { color: c.text, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  }),
);
