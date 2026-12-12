/**
 * Manual Entry — also the confirmation step for scanned QR codes, so every
 * account (typed or scanned) is reviewed, validated and saved through one path.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { formatCode, generateCode } from '@/core/crypto/otp';
import { HASH_ALGORITHMS, OTP_DIGITS } from '@/core/crypto/types';
import {
  EMPTY_FORM,
  formFromParams,
  validateManualEntry,
  type FormField,
  type ManualEntryForm,
} from '@/features/vault/manualEntry';
import type { PendingDraft } from '@/features/vault/vaultStore';
import { vaultStore } from '@/features/vault/vaultStoreInstance';
import { Banner } from '@/ui/Banner';
import { Button } from '@/ui/Button';
import { Segmented } from '@/ui/Segmented';
import { TextField } from '@/ui/TextField';
import { makeStyles, space } from '@/ui/theme';
import { useNow } from '@/ui/useNow';

/**
 * Keep the secret out of keyboard learning, autofill, and suggestion strips.
 * `visible-password` on Android switches most IMEs to a non-learning layout.
 */
const SECRET_INPUT_PROPS = {
  autoCapitalize: 'characters',
  autoCorrect: false,
  spellCheck: false,
  autoComplete: 'off',
  importantForAutofill: 'no',
  textContentType: 'none',
} as const;

export default function AddAccountScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { source } = useLocalSearchParams<{ source?: string }>();

  // Consume the scanned draft exactly once, on first render.
  const [draft] = useState<PendingDraft | null>(() =>
    source === 'scan' ? vaultStore.getState().takePendingDraft() : null,
  );
  const [form, setForm] = useState<ManualEntryForm>(() => (draft !== null ? formFromParams(draft.params) : EMPTY_FORM));
  const [touched, setTouched] = useState<Partial<Record<FormField, boolean>>>({});
  const [showSecret, setShowSecret] = useState(draft === null);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  const validation = useMemo(() => validateManualEntry(form), [form]);
  const now = useNow();
  const update = (patch: Partial<ManualEntryForm>) => setForm((f) => ({ ...f, ...patch }));
  const touch = (field: FormField) => setTouched((t) => ({ ...t, [field]: true }));
  const errorFor = (field: FormField) => (touched[field] === true ? validation.errors[field] : undefined);

  // Live preview so the user can compare with the code the website expects.
  const preview =
    validation.params !== null && validation.params.type === 'totp'
      ? formatCode(generateCode(validation.params, now))
      : null;

  const secretHint =
    validation.secretStatus === null
      ? 'Base32 key from the service, e.g. JBSW Y3DP EHPK 3PXP. Spaces are ignored.'
      : `${validation.secretStatus.length} characters · ${validation.secretStatus.bits}-bit key${
          validation.secretStatus.weak ? ' · shorter than the recommended 128 bits' : ''
        }`;

  const save = async () => {
    setTouched({ issuer: true, accountName: true, secret: true, period: true });
    if (validation.params === null) return;
    setSaving(true);
    try {
      const result = await vaultStore.getState().addAccount(validation.params);
      if (!result.ok) {
        const label = [result.existing.issuer, result.existing.accountName].filter(Boolean).join(' · ');
        Alert.alert('Already added', `This key is already in your vault as "${label}".`);
        return;
      }
      router.back();
    } catch {
      Alert.alert('Could not save', 'The account could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {draft?.warnings.map((w) => (
        <Banner key={w.code} tone="warning">
          {w.message}
        </Banner>
      ))}

      <TextField
        label="Service"
        placeholder="GitHub"
        value={form.issuer}
        onChangeText={(issuer) => update({ issuer })}
        onBlur={() => touch('issuer')}
        error={errorFor('issuer')}
        autoCorrect={false}
        maxLength={256}
      />
      <TextField
        label="Account"
        placeholder="you@example.com"
        value={form.accountName}
        onChangeText={(accountName) => update({ accountName })}
        onBlur={() => touch('accountName')}
        error={errorFor('accountName')}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={256}
      />
      <TextField
        label="Secret key"
        placeholder="JBSW Y3DP EHPK 3PXP"
        value={form.secret}
        onChangeText={(secret) => update({ secret })}
        onBlur={() => touch('secret')}
        // Show errors as soon as there is input: catching a typo early is the point.
        error={form.secret !== '' || touched.secret === true ? validation.errors.secret : undefined}
        hint={secretHint}
        monospace
        secureTextEntry={!showSecret}
        keyboardType={showSecret && Platform.OS === 'android' ? 'visible-password' : 'default'}
        {...SECRET_INPUT_PROPS}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showSecret ? 'Hide secret' : 'Show secret'}
            onPress={() => setShowSecret((v) => !v)}
            hitSlop={8}
          >
            <Text style={styles.toggle}>{showSecret ? 'Hide' : 'Show'}</Text>
          </Pressable>
        }
      />

      {form.hotpCounter !== null ? (
        <Banner tone="info">{`Counter-based (HOTP) account, starting at counter ${form.hotpCounter}.`}</Banner>
      ) : null}

      <Pressable accessibilityRole="button" onPress={() => setAdvanced((v) => !v)}>
        <Text style={styles.link}>
          {advanced ? 'Hide advanced options' : 'Advanced options (algorithm, digits, period)'}
        </Text>
      </Pressable>

      {advanced ? (
        <View style={styles.advanced}>
          <Segmented
            label="Algorithm"
            options={HASH_ALGORITHMS}
            value={form.algorithm}
            onChange={(algorithm) => update({ algorithm })}
          />
          <Segmented
            label="Digits"
            options={OTP_DIGITS}
            value={form.digits}
            onChange={(digits) => update({ digits })}
          />
          {form.hotpCounter === null ? (
            <TextField
              label="Period (seconds)"
              value={form.period}
              onChangeText={(period) => update({ period })}
              onBlur={() => touch('period')}
              error={errorFor('period')}
              keyboardType="number-pad"
              maxLength={4}
            />
          ) : null}
        </View>
      ) : null}

      {preview !== null ? (
        <View style={styles.preview} accessibilityLabel={`Current code ${preview}`}>
          <Text style={styles.previewLabel}>Current code — check it matches the service</Text>
          <Text style={styles.previewCode}>{preview}</Text>
        </View>
      ) : null}

      <Button title="Save account" onPress={() => void save()} loading={saving} disabled={validation.params === null} />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.xl, gap: space.lg },
    toggle: { color: c.accent, fontWeight: '600', paddingLeft: space.sm },
    link: { color: c.accent, fontSize: 15 },
    advanced: { gap: space.lg },
    preview: { alignItems: 'center', gap: space.xs, paddingVertical: space.md },
    previewLabel: { color: c.textMuted, fontSize: 13 },
    previewCode: {
      color: c.text,
      fontSize: 32,
      fontWeight: '600',
      letterSpacing: 2,
      fontVariant: ['tabular-nums'],
    },
  }),
);
