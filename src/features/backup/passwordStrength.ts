/**
 * Lightweight backup-password strength estimate (no dictionary download —
 * the app is offline). Deliberately conservative: it estimates search space
 * from character classes and then penalises the patterns attackers try first.
 * The backup file is offline-attackable, so export requires at least "Fair".
 */
import { MIN_BACKUP_PASSWORD_LENGTH, normalizePassword } from '@/core/crypto/backupCrypto';

export type StrengthScore = 0 | 1 | 2 | 3 | 4;
export const STRENGTH_LABELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'] as const;

export interface PasswordAssessment {
  score: StrengthScore;
  label: (typeof STRENGTH_LABELS)[number];
  /** Estimated bits after penalties. */
  bits: number;
  acceptable: boolean;
  feedback: string | null;
}

const COMMON = [
  'password',
  'passwort',
  'qwerty',
  'letmein',
  'welcome',
  'admin',
  'sentinel',
  'backup',
  'iloveyou',
  'monkey',
  'dragon',
  '123456',
  '111111',
  'abc123',
  'пароль',
  'summer',
  'winter',
  'spring',
  'autumn',
  'love',
  'hunter',
  'secret',
  'football',
  'baseball',
  'princess',
  'sunshine',
  'master',
  'shadow',
  'trustno1',
];
const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

/** Ordered pairs that continue an alphabet, digit or keyboard-row sequence (either direction). */
const SEQUENCE_PAIRS = new Set(
  SEQUENCES.flatMap((seq) => {
    const pairs: string[] = [];
    for (let i = 0; i + 1 < seq.length; i++) pairs.push(seq.slice(i, i + 2), seq.charAt(i + 1) + seq.charAt(i));
    return pairs;
  }),
);

/**
 * Effective length: a run of 3+ sequential characters ("abcd", "4321",
 * "qwer") counts as 1.5 characters, a repeated character as 0.25.
 */
function effectiveLength(chars: readonly string[]): { length: number; sequential: boolean } {
  const lower = chars.map((c) => c.toLowerCase());
  const seen = new Set<string>();
  let length = 0;
  let sequential = false;
  let i = 0;
  while (i < lower.length) {
    let j = i + 1;
    while (j < lower.length && SEQUENCE_PAIRS.has(`${lower[j - 1]}${lower[j]}`)) j++;
    if (j - i >= 3) {
      length += 1.5;
      sequential = true;
      for (let k = i; k < j; k++) seen.add(lower[k] ?? '');
      i = j;
      continue;
    }
    const c = lower[i] ?? '';
    length += seen.has(c) ? 0.25 : 1;
    seen.add(c);
    i++;
  }
  return { length, sequential };
}

export function assessPassword(password: string): PasswordAssessment {
  const chars = [...normalizePassword(password)];
  const length = chars.length;
  const lower = chars.join('').toLowerCase();

  let pool = 0;
  if (chars.some((c) => /[a-z]/.test(c))) pool += 26;
  if (chars.some((c) => /[A-Z]/.test(c))) pool += 26;
  if (chars.some((c) => /[0-9]/.test(c))) pool += 10;
  if (chars.some((c) => /[^A-Za-z0-9]/.test(c) && c.charCodeAt(0) < 128)) pool += 33;
  if (chars.some((c) => c.charCodeAt(0) >= 128)) pool += 100;

  const effective = effectiveLength(chars);
  let bits = pool > 0 ? effective.length * Math.log2(pool) : 0;

  let feedback: string | null = null;
  if (COMMON.some((w) => lower.includes(w))) {
    bits -= 20;
    feedback = 'Avoid common words like "password" or "qwerty".';
  }
  if (effective.sequential) feedback ??= 'Avoid sequences like "1234" or "abcd".';
  if (/(19|20)\d\d/.test(lower)) {
    bits -= 8;
    feedback ??= 'Avoid years and dates.';
  }
  // "Word + digits + symbol" is the first mask every cracking tool tries.
  if (/^[A-Z]?[a-z]+\d+[^A-Za-z0-9]{0,2}$/.test(chars.join(''))) {
    bits -= 10;
    feedback ??= 'Word + numbers + symbol is the first pattern attackers try.';
  }
  bits = Math.max(0, bits);

  let score: StrengthScore = bits < 30 ? 0 : bits < 45 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  if (length < MIN_BACKUP_PASSWORD_LENGTH) {
    score = 0;
    feedback = `Use at least ${MIN_BACKUP_PASSWORD_LENGTH} characters.`;
  }
  if (feedback === null && score < 3) feedback = 'Longer is stronger: try four or more random words.';

  return { score, label: STRENGTH_LABELS[score], bits: Math.round(bits), acceptable: score >= 2, feedback };
}
