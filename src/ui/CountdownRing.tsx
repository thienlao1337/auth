/**
 * Smooth TOTP countdown ring.
 *
 * The animation is derived from the wall clock, never from a running counter:
 * whenever the TOTP window changes (or the app returns to the foreground) the
 * ring is re-seeded from `Date.now()` and a single linear UI-thread animation
 * runs to the end of the window. JS-thread jank, backgrounding or a paused
 * timer therefore can't make it drift from the code it describes.
 *
 * With "Reduce Motion" on, the ring steps once per second instead.
 */
import { useEffect } from 'react';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { getTotpWindow } from '@/core/crypto/totp';

import { useColors } from './theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface CountdownRingProps {
  period: number;
  /** Wall-clock time of the current render (from `useNow`). */
  now: number;
  color: string;
  /** Re-seed when this flips to true (e.g. app returned to foreground). */
  active: boolean;
  size?: number;
  strokeWidth?: number;
}

export function CountdownRing({ period, now, color, active, size = 30, strokeWidth = 3 }: CountdownRingProps) {
  const c = useColors();
  const reducedMotion = useReducedMotion();
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;

  // Elapsed fraction of the window: 0 → full ring, 1 → empty.
  const elapsed = useSharedValue(getTotpWindow(now, period).progress);
  const { counter } = getTotpWindow(now, period);

  // Smooth mode: re-seed once per window (and on foreground), animate to the end.
  useEffect(() => {
    if (reducedMotion || !active) return;
    const w = getTotpWindow(Date.now(), period);
    cancelAnimation(elapsed);
    elapsed.set(w.progress);
    elapsed.set(withTiming(1, { duration: w.remainingMs, easing: Easing.linear }));
    return () => cancelAnimation(elapsed);
  }, [counter, period, active, reducedMotion, elapsed]);

  // Reduced-motion mode: one discrete step per render tick.
  useEffect(() => {
    if (!reducedMotion) return;
    elapsed.set(getTotpWindow(now, period).progress);
  }, [now, period, reducedMotion, elapsed]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * elapsed.get(),
  }));

  return (
    <Svg width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.track} strokeWidth={strokeWidth} fill="none" />
      <AnimatedCircle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        fill="none"
        strokeDasharray={`${circumference} ${circumference}`}
        animatedProps={animatedProps}
        // Start at 12 o'clock, deplete clockwise.
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </Svg>
  );
}
