/**
 * Vault home: live codes with clock-synced countdown rings, search, tap-to-copy.
 *
 * Every row derives its code and countdown from one shared `now` (aligned to
 * the second boundary), so all codes with the same period rotate on the same
 * frame. The ring itself animates on the UI thread (see CountdownRing).
 */
import { useIsFocused, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatCode, generateCode } from '@/core/crypto/otp';
import { getTotpWindow } from '@/core/crypto/totp';
import { ephemeralClipboard } from '@/core/security/adapters/expoClipboard';
import { CLIPBOARD_CLEAR_MS } from '@/core/security/clipboardGuard';
import { useAppState } from '@/core/security/useAppState';
import type { VaultAccount } from '@/core/storage/vaultSchema';
import {
  countdownTone,
  filterAccounts,
  sortAccounts,
  totpPeriods,
  windowsEnteringWarning,
} from '@/features/vault/accountList';
import { haptics } from '@/features/vault/haptics';
import { loadSampleAccounts } from '@/features/vault/loadSampleAccounts';
import { useVault, vaultStore } from '@/features/vault/vaultStoreInstance';
import { Button } from '@/ui/Button';
import { CountdownRing } from '@/ui/CountdownRing';
import { Icon, type IconName } from '@/ui/Icon';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

const TOAST_MS = 2_500;

const displayTitle = (a: VaultAccount) => (a.issuer !== '' ? a.issuer : a.accountName);

// ─── Row ────────────────────────────────────────────────────────────────────

interface AccountRowProps {
  account: VaultAccount;
  now: number;
  active: boolean;
  onCopied(title: string): void;
  onEdit(id: string): void;
}

const AccountRow = memo(function AccountRow({ account, now, active, onCopied, onEdit }: AccountRowProps) {
  const styles = useStyles();
  const c = useColors();
  // HOTP codes are revealed on demand and held only in this row's state.
  const [hotpCode, setHotpCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const title = displayTitle(account);
  const subtitle = account.issuer !== '' ? account.accountName : '';

  let code: string;
  let seconds: number | null = null;
  let toneColor = c.accent;
  let codeColor = c.text;
  if (account.type === 'totp') {
    code = formatCode(generateCode(account, now));
    seconds = getTotpWindow(now, account.period).secondsRemaining;
    const tone = countdownTone(seconds);
    if (tone !== 'normal') {
      toneColor = tone === 'warning' ? c.warning : c.danger;
      codeColor = toneColor;
    }
  } else {
    code = hotpCode ?? '•'.repeat(account.digits);
  }

  const copy = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (account.type === 'hotp') {
        // Persist counter+1 BEFORE revealing the code for `counter`: a crash
        // after reveal can then never cause the same code to be shown twice.
        const counter = account.counter;
        await vaultStore.getState().advanceHotpCounter(account.id);
        const next = generateCode({ ...account, counter }, Date.now());
        setHotpCode(formatCode(next));
        await ephemeralClipboard.copy(next);
      } else {
        // Recompute at tap time: the rendered code may be up to a frame old.
        await ephemeralClipboard.copy(generateCode(account, Date.now()));
      }
      haptics.success();
      onCopied(title);
    } catch {
      Alert.alert('Could not copy', 'The code could not be copied. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const spoken = code.replace(/\s/g, '').split('').join(' ');
  const accessibilityLabel =
    account.type === 'totp'
      ? `${title}${subtitle !== '' ? `, ${subtitle}` : ''}. Code ${spoken}. ${seconds ?? 0} seconds left.`
      : `${title}${subtitle !== '' ? `, ${subtitle}` : ''}. Counter-based code${hotpCode !== null ? ` ${spoken}` : ''}.`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={account.type === 'totp' ? 'Copies the code.' : 'Generates the next code and copies it.'}
      accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: 'Edit or delete' }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'longpress' ? onEdit(account.id) : void copy())}
      onPress={() => void copy()}
      onLongPress={() => onEdit(account.id)}
      delayLongPress={350}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.rowText}>
        <Text style={styles.issuer} numberOfLines={1}>
          {title}
        </Text>
        {subtitle !== '' ? (
          <Text style={styles.account} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        <Text style={[styles.code, { color: codeColor }]} numberOfLines={1} adjustsFontSizeToFit>
          {code}
        </Text>
      </View>
      {account.type === 'totp' ? (
        <View style={styles.ringBox}>
          <CountdownRing period={account.period} now={now} color={toneColor} active={active} size={40} />
          <Text style={[styles.ringSeconds, { color: toneColor === c.accent ? c.textMuted : toneColor }]}>
            {seconds}
          </Text>
        </View>
      ) : (
        <View style={styles.hotpBox}>
          <Text style={styles.hotpLabel}>{hotpCode === null ? 'Tap' : 'Next'}</Text>
          <Text style={styles.hotpCounter}>#{account.counter}</Text>
        </View>
      )}
    </Pressable>
  );
});

// ─── Screen ─────────────────────────────────────────────────────────────────

function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress(): void }) {
  const styles = useStyles();
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [styles.headerButton, pressed && styles.rowPressed]}
    >
      <Icon name={icon} color={c.text} />
    </Pressable>
  );
}

function EmptyVault({ onScan, onEnterKey }: { onScan(): void; onEnterKey(): void }) {
  const styles = useStyles();
  const c = useColors();
  const [loading, setLoading] = useState(false);
  const loadDemo = async () => {
    setLoading(true);
    try {
      await loadSampleAccounts();
    } finally {
      setLoading(false);
    }
  };
  return (
    <View style={styles.empty}>
      <Icon name="shield" size={56} color={c.accent} />
      <Text style={styles.emptyTitle}>Your vault is empty</Text>
      <Text style={styles.emptyBody}>
        Add an account by scanning the QR code on a service&apos;s two-factor setup page, or type its setup key. Codes
        are generated on this device only — nothing ever leaves it.
      </Text>
      <View style={styles.emptyActions}>
        <Button title="Scan QR code" onPress={onScan} />
        <Button title="Enter setup key" variant="secondary" onPress={onEnterKey} />
        <Button
          title="Try with sample accounts"
          variant="ghost"
          loading={loading}
          onPress={() => void loadDemo()}
          accessibilityHint="Adds demo accounts built from public RFC test secrets."
        />
      </View>
    </View>
  );
}

export default function VaultHome() {
  const styles = useStyles();
  const c = useColors();
  const router = useRouter();
  const accounts = useVault((s) => s.accounts);
  const now = useNow();
  const appState = useAppState();
  const focused = useIsFocused();
  const active = appState === 'active';

  const [query, setQuery] = useState('');
  const visible = useMemo(() => sortAccounts(filterAccounts(accounts, query)), [accounts, query]);
  const periods = useMemo(() => totpPeriods(visible), [visible]);

  // One soft pulse per countdown window entering its last 5 s.
  const pulsed = useRef(new Set<string>());
  useEffect(() => {
    if (!focused || !active) return;
    const keys = windowsEnteringWarning(periods, now);
    const fresh = keys.filter((k) => !pulsed.current.has(k));
    if (fresh.length === 0) return;
    if (pulsed.current.size > 64) pulsed.current.clear();
    fresh.forEach((k) => pulsed.current.add(k));
    haptics.tick();
  }, [now, periods, focused, active]);

  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    if (toast === null) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const onCopied = useCallback((title: string) => {
    setToast({ id: Date.now(), text: `${title} code copied · clears in ${CLIPBOARD_CLEAR_MS / 1000} s` });
  }, []);
  const onEdit = useCallback((id: string) => router.push({ pathname: '/edit', params: { id } }), [router]);

  const isEmpty = accounts.length === 0;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          SentinelOTP
        </Text>
        <View style={styles.headerActions}>
          <HeaderButton icon="settings" label="Settings" onPress={() => router.push('/settings')} />
          <HeaderButton icon="lock" label="Lock vault" onPress={() => vaultStore.getState().lock()} />
        </View>
      </View>

      {isEmpty ? (
        <EmptyVault onScan={() => router.push('/scan')} onEnterKey={() => router.push('/add')} />
      ) : (
        <>
          <View style={styles.search}>
            <Icon name="search" size={18} color={c.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={`Search ${accounts.length} account${accounts.length === 1 ? '' : 's'}`}
              placeholderTextColor={c.textMuted}
              selectionColor={c.accent}
              accessibilityLabel="Search accounts"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              returnKeyType="search"
              clearButtonMode="never"
              style={styles.searchInput}
            />
            {query !== '' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setQuery('')}
                hitSlop={10}
              >
                <Icon name="close" size={18} color={c.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <FlatList
            data={visible}
            keyExtractor={(a) => a.id}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            renderItem={({ item }) => (
              <AccountRow account={item} now={now} active={active && focused} onCopied={onCopied} onEdit={onEdit} />
            )}
            ListEmptyComponent={<Text style={styles.noMatches}>No accounts match “{query.trim()}”.</Text>}
            ListFooterComponent={
              visible.length > 0 ? <Text style={styles.hint}>Tap to copy · long-press to edit</Text> : undefined
            }
          />
        </>
      )}

      {toast !== null ? (
        <Animated.View
          key={toast.id}
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(180)}
          style={styles.toast}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
        >
          <Text style={styles.toastText}>{toast.text}</Text>
        </Animated.View>
      ) : null}

      {!isEmpty ? (
        <SafeAreaView edges={['bottom']} style={styles.footer}>
          <View style={styles.footerButton}>
            <Button title="Scan QR" onPress={() => router.push('/scan')} />
          </View>
          <View style={styles.footerButton}>
            <Button title="Enter key" variant="secondary" onPress={() => router.push('/add')} />
          </View>
        </SafeAreaView>
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingLeft: space.xl,
      paddingRight: space.md,
      paddingVertical: space.sm,
    },
    title: { color: c.text, fontSize: 28, fontWeight: '700' },
    headerActions: { flexDirection: 'row', gap: space.xs },
    headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      marginHorizontal: space.lg,
      marginBottom: space.md,
      paddingHorizontal: space.md,
      backgroundColor: c.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    searchInput: { flex: 1, color: c.text, fontSize: 16, paddingVertical: space.md },
    list: { paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.xl },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      backgroundColor: c.surface,
      borderRadius: radius.lg,
      paddingVertical: space.md,
      paddingHorizontal: space.lg,
      borderWidth: 1,
      borderColor: c.border,
    },
    rowPressed: { backgroundColor: c.surfaceRaised },
    rowText: { flex: 1, gap: 2 },
    issuer: { color: c.text, fontSize: 16, fontWeight: '600' },
    account: { color: c.textMuted, fontSize: 13 },
    code: {
      fontSize: 32,
      fontWeight: '600',
      letterSpacing: 2,
      marginTop: space.xs,
      fontVariant: ['tabular-nums'],
    },
    ringBox: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    ringSeconds: {
      position: 'absolute',
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    hotpBox: { alignItems: 'center', minWidth: 40 },
    hotpLabel: { color: c.accent, fontSize: 13, fontWeight: '600' },
    hotpCounter: { color: c.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] },
    hint: { color: c.textMuted, fontSize: 12, textAlign: 'center', marginTop: space.md },
    noMatches: { color: c.textMuted, textAlign: 'center', marginTop: space.xxl, paddingHorizontal: space.xl },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.md },
    emptyTitle: { color: c.text, fontSize: 22, fontWeight: '700', marginTop: space.sm },
    emptyBody: { color: c.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
    emptyActions: { alignSelf: 'stretch', gap: space.sm, marginTop: space.lg },
    toast: {
      position: 'absolute',
      bottom: 110,
      alignSelf: 'center',
      backgroundColor: c.surfaceRaised,
      borderColor: c.border,
      borderWidth: 1,
      paddingHorizontal: space.lg,
      paddingVertical: space.sm + 2,
      borderRadius: radius.lg,
      maxWidth: '90%',
    },
    toastText: { color: c.text, fontSize: 14, fontWeight: '500' },
    footer: {
      flexDirection: 'row',
      gap: space.md,
      paddingHorizontal: space.lg,
      paddingTop: space.sm,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.bg,
    },
    footerButton: { flex: 1 },
  }),
);
