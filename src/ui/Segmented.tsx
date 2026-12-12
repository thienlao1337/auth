import { Pressable, StyleSheet, Text, View } from 'react-native';

import { font, makeStyles, radius, space } from './theme';

interface SegmentedProps<T extends string | number> {
  label: string;
  options: readonly T[];
  value: T;
  onChange(value: T): void;
  format?(value: T): string;
}

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  format = String,
}: SegmentedProps<T>) {
  const styles = useStyles();
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <Pressable
              key={String(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option)}
              style={[styles.item, selected && styles.itemSelected]}
            >
              <Text style={[styles.text, selected && styles.textSelected]}>{format(option)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { gap: space.xs },
    label: { ...font.label, color: c.textMuted },
    row: {
      flexDirection: 'row',
      backgroundColor: c.surface,
      borderRadius: radius.md,
      padding: 3,
      borderWidth: 1,
      borderColor: c.border,
    },
    item: {
      flex: 1,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
    },
    itemSelected: { backgroundColor: c.surfaceRaised },
    text: { color: c.textMuted, fontWeight: '600' },
    textSelected: { color: c.text },
  }),
);
