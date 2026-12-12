import { StyleSheet, Text, View } from 'react-native';

import { makeStyles, radius, space, useColors } from './theme';

export function Banner({ tone, children }: { tone: 'warning' | 'danger' | 'info' | 'success'; children: string }) {
  const styles = useStyles();
  const c = useColors();
  const color =
    tone === 'warning' ? c.warning : tone === 'danger' ? c.danger : tone === 'success' ? c.success : c.accent;
  return (
    <View
      accessibilityRole={tone === 'info' || tone === 'success' ? 'summary' : 'alert'}
      style={[styles.box, { borderColor: color }]}
    >
      <Text style={[styles.text, { color }]}>{children}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    box: {
      borderWidth: 1,
      borderRadius: radius.md,
      padding: space.md,
      backgroundColor: c.surface,
    },
    text: { fontSize: 14, lineHeight: 20 },
  }),
);
