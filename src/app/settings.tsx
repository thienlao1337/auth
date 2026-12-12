/**
 * Settings: auto-lock, appearance, haptics, encrypted backup, demo mode.
 */
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';

import { AUTO_LOCK_TIMEOUTS, type AutoLockTimeout } from '@/core/security/autoLock';
import { SCREENSHOTS_ALLOWED } from '@/core/security/useSecureScreen';
import { APPEARANCES, type Appearance } from '@/core/storage/settingsStorage';
import { loadSampleAccounts } from '@/features/vault/loadSampleAccounts';
import { SAMPLE_ACCOUNTS } from '@/features/vault/sampleAccounts';
import { useSettings, settingsStore } from '@/features/vault/settingsStoreInstance';
import { useVault, vaultStore } from '@/features/vault/vaultStoreInstance';
import { ContentRow, ListRow, Section, SwitchRow } from '@/ui/Section';
import { Segmented } from '@/ui/Segmented';
import { makeStyles, space } from '@/ui/theme';

const AUTO_LOCK_LABELS: Readonly<Record<AutoLockTimeout, string>> = {
  immediate: 'Instantly',
  '30s': '30 s',
  '1m': '1 min',
  '5m': '5 min',
};

const APPEARANCE_LABELS: Readonly<Record<Appearance, string>> = { dark: 'Dark', light: 'Light', system: 'System' };

export default function SettingsScreen() {
  const styles = useStyles();
  const router = useRouter();
  const autoLock = useSettings((s) => s.autoLock);
  const appearance = useSettings((s) => s.appearance);
  const hapticsOn = useSettings((s) => s.haptics);
  const accountCount = useVault((s) => s.accounts.length);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const update = settingsStore.getState().update;

  const confirmLoadDemo = () =>
    Alert.alert(
      'Load sample accounts?',
      `Adds ${SAMPLE_ACCOUNTS.length} demo accounts (GitHub, AWS Root, Cloudflare, Proton…) generated from the public RFC 4226/6238 test secrets. They're marked “(demo)” and can be deleted any time. Never use these secrets for real accounts.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Load',
          onPress: () => {
            setLoadingDemo(true);
            loadSampleAccounts()
              .then((added) =>
                Alert.alert(
                  added > 0 ? 'Sample accounts added' : 'Already loaded',
                  added > 0
                    ? `${added} demo account${added === 1 ? '' : 's'} added to your vault.`
                    : 'All sample accounts are already in your vault.',
                ),
              )
              .catch(() => Alert.alert('Could not add sample accounts', 'Saving the vault failed. Please try again.'))
              .finally(() => setLoadingDemo(false));
          },
        },
      ],
    );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <Section
        title="Security"
        footer="How long SentinelOTP may stay in the background before it locks. On lock, decrypted secrets are wiped from memory and the device unlock is required again."
      >
        <ContentRow>
          <Segmented
            label="Auto-lock"
            options={AUTO_LOCK_TIMEOUTS}
            value={autoLock}
            format={(v) => AUTO_LOCK_LABELS[v]}
            onChange={(v) => void update({ autoLock: v })}
          />
        </ContentRow>
        <ListRow label="Lock now" onPress={() => vaultStore.getState().lock()} accessibilityHint="Locks the vault." />
        <ListRow label="Screenshots & recording" value={SCREENSHOTS_ALLOWED ? 'Allowed (dev build)' : 'Blocked'} />
      </Section>

      <Section title="Appearance">
        <ContentRow>
          <Segmented
            label="Theme"
            options={APPEARANCES}
            value={appearance}
            format={(v) => APPEARANCE_LABELS[v]}
            onChange={(v) => void update({ appearance: v })}
          />
        </ContentRow>
        <SwitchRow
          label="Haptics"
          detail="A soft pulse when codes are about to change, and when a code is copied."
          value={hapticsOn}
          onValueChange={(v) => void update({ haptics: v })}
        />
      </Section>

      <Section
        title="Backup"
        footer="Backups are encrypted with a password you choose (PBKDF2-SHA256, 600 000 iterations · AES-256-GCM). SentinelOTP never uploads anything: you decide where the file goes. Without the password, the backup cannot be recovered."
      >
        <ListRow
          label="Export encrypted backup"
          detail={
            accountCount === 0 ? 'Your vault is empty.' : `${accountCount} account${accountCount === 1 ? '' : 's'}`
          }
          disabled={accountCount === 0}
          onPress={() => router.push('/backup-export')}
        />
        <ListRow
          label="Import backup"
          detail="Restore a .sentinel file"
          onPress={() => router.push('/backup-import')}
        />
      </Section>

      <Section title="Demo mode">
        <ListRow
          label={loadingDemo ? 'Adding sample accounts…' : 'Load sample accounts'}
          detail="Try SentinelOTP with demo accounts built from public RFC test vectors."
          disabled={loadingDemo}
          onPress={confirmLoadDemo}
        />
      </Section>

      <Section
        title="About"
        footer="Your secrets are encrypted with AES-256-GCM under a key protected by the iOS Keychain / Android Keystore, and never leave this device unless you export a backup."
      >
        <ListRow label="Version" value={Constants.expoConfig?.version ?? '—'} />
        <ListRow label="Accounts" value={String(accountCount)} />
        <ListRow label="Network" value="Not used" />
      </Section>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl * 2 },
  }),
);
