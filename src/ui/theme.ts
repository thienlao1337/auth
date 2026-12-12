/**
 * Design tokens. Dark-first; light mode is an opt-in (Settings → Appearance).
 *
 * Components read the active palette through `useColors()` / `makeStyles()`
 * instead of importing colors statically, so switching appearance re-renders
 * with the right StyleSheet (cached per palette, not rebuilt per render).
 */
import { createContext, useContext } from 'react';

export interface Palette {
  scheme: 'dark' | 'light';
  bg: string;
  surface: string;
  surfaceRaised: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  success: string;
  warning: string;
  danger: string;
  /** Unfilled part of countdown rings and strength meters. */
  track: string;
}

export const palettes: Readonly<Record<Palette['scheme'], Palette>> = {
  dark: {
    scheme: 'dark',
    bg: '#0B0F14',
    surface: '#131A22',
    surfaceRaised: '#1A232E',
    border: '#243041',
    text: '#E6EDF3',
    textMuted: '#8B98A9',
    accent: '#4C9EFF',
    accentText: '#0B0F14',
    success: '#3FB950',
    warning: '#D29922',
    danger: '#F85149',
    track: '#243041',
  },
  light: {
    scheme: 'light',
    bg: '#F4F6F9',
    surface: '#FFFFFF',
    surfaceRaised: '#E9EDF2',
    border: '#D0D7DE',
    text: '#1F2328',
    textMuted: '#59636E',
    accent: '#0969DA',
    accentText: '#FFFFFF',
    success: '#1A7F37',
    warning: '#9A6700',
    danger: '#CF222E',
    track: '#D8DEE4',
  },
};

const ThemeContext = createContext<Palette>(palettes.dark);
export const ThemeProvider = ThemeContext.Provider;

export function useColors(): Palette {
  return useContext(ThemeContext);
}

/** `const useStyles = makeStyles((c) => StyleSheet.create({...}))`, then `const styles = useStyles()`. */
export function makeStyles<T>(factory: (c: Palette) => T): () => T {
  const cache = new WeakMap<Palette, T>();
  return function useStyles() {
    const palette = useColors();
    let styles = cache.get(palette);
    if (styles === undefined) {
      styles = factory(palette);
      cache.set(palette, styles);
    }
    return styles;
  };
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16 } as const;
export const font = {
  mono: { fontVariant: ['tabular-nums'] as 'tabular-nums'[] },
  title: { fontSize: 28, fontWeight: '700' as const },
  body: { fontSize: 16 },
  small: { fontSize: 13 },
  /** Section labels: SMALL CAPS-like. */
  label: {
    fontSize: 13,
    fontWeight: '600' as const,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5,
  },
};
