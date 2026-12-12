/** Grouped settings-style sections and rows. */
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Icon } from './Icon';
import { font, makeStyles, radius, space, useColors } from './theme';

export function Section({ title, footer, children }: { title: string; footer?: string; children: ReactNode }) {
  const styles = useStyles();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.card}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={styles.divider} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer !== undefined ? <Text style={styles.footer}>{footer}</Text> : null}
    </View>
  );
}

interface ListRowProps {
  label: string;
  value?: string;
  detail?: string;
  onPress?(): void;
  destructive?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}

export function ListRow({
  label,
  value,
  detail,
  onPress,
  destructive = false,
  disabled = false,
  accessibilityHint,
}: ListRowProps) {
  const styles = useStyles();
  const c = useColors();
  const body = (
    <>
      <View style={styles.rowText}>
        <Text
          style={[styles.label, destructive && { color: c.danger }, onPress && !destructive && { color: c.accent }]}
        >
          {label}
        </Text>
        {detail !== undefined ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {value !== undefined ? <Text style={styles.value}>{value}</Text> : null}
      {onPress !== undefined && !destructive ? <Icon name="chevron" size={18} color={c.textMuted} /> : null}
    </>
  );
  if (onPress === undefined) {
    return (
      <View style={styles.row} accessible accessibilityLabel={[label, value, detail].filter(Boolean).join(', ')}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint ?? detail}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {body}
    </Pressable>
  );
}

export function SwitchRow({
  label,
  detail,
  value,
  onValueChange,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onValueChange(v: boolean): void;
}) {
  const styles = useStyles();
  const c = useColors();
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.label}>{label}</Text>
        {detail !== undefined ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={detail}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ true: c.accent, false: c.track }}
      />
    </View>
  );
}

/** A row that hosts arbitrary content (e.g. a segmented control). */
export function ContentRow({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.content}>{children}</View>;
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    section: { gap: space.sm },
    title: { ...font.label, color: c.textMuted, marginLeft: space.sm },
    card: {
      backgroundColor: c.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      overflow: 'hidden',
    },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: space.lg },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      minHeight: 52,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    content: { padding: space.md },
    pressed: { backgroundColor: c.surfaceRaised },
    disabled: { opacity: 0.45 },
    rowText: { flex: 1, gap: 2 },
    label: { color: c.text, fontSize: 16 },
    detail: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
    value: { color: c.textMuted, fontSize: 15, fontVariant: ['tabular-nums'] },
    footer: { color: c.textMuted, fontSize: 13, lineHeight: 18, marginHorizontal: space.sm },
  }),
);
