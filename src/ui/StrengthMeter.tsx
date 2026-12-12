import { StyleSheet, Text, View } from 'react-native';

import { makeStyles, space, useColors } from './theme';

/** 4-segment strength bar. `score` 0–4; segments fill for scores 1–4. */
export function StrengthMeter({ score, label, feedback }: { score: number; label: string; feedback: string | null }) {
  const styles = useStyles();
  const c = useColors();
  const color = score <= 1 ? c.danger : score === 2 ? c.warning : c.success;
  return (
    <View style={styles.wrap} accessible accessibilityLabel={`Password strength: ${label}. ${feedback ?? ''}`}>
      <View style={styles.bar}>
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={[styles.segment, { backgroundColor: score >= i ? color : c.track }]} />
        ))}
      </View>
      <Text style={styles.text}>
        <Text style={{ color, fontWeight: '600' }}>{label}</Text>
        {feedback !== null ? ` · ${feedback}` : ''}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { gap: space.xs },
    bar: { flexDirection: 'row', gap: space.xs },
    segment: { flex: 1, height: 4, borderRadius: 2 },
    text: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
  }),
);
