import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { font, makeStyles, radius, space, useColors } from './theme';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  monospace?: boolean;
  right?: React.ReactNode;
}

export function TextField({ label, error, hint, monospace = false, right, ...input }: TextFieldProps) {
  const styles = useStyles();
  const c = useColors();
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.row, error !== undefined && styles.rowError]}>
        <TextInput
          placeholderTextColor={c.textMuted}
          selectionColor={c.accent}
          accessibilityLabel={label}
          style={[styles.input, monospace && styles.mono]}
          {...input}
        />
        {right}
      </View>
      {error !== undefined ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : hint !== undefined ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { gap: space.xs },
    label: { ...font.label, color: c.textMuted },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      paddingHorizontal: space.md,
    },
    rowError: { borderColor: c.danger },
    input: { flex: 1, color: c.text, fontSize: 16, paddingVertical: space.md },
    mono: { fontFamily: 'Menlo', letterSpacing: 1 },
    error: { color: c.danger, fontSize: 13 },
    hint: { color: c.textMuted, fontSize: 13 },
  }),
);
