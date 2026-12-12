import { describe, expect, it } from 'vitest';

import { assessPassword } from '../passwordStrength';

describe('assessPassword', () => {
  it.each(['', 'abc', 'Tr0ub4!'])('rejects anything under 8 characters (%j)', (p) => {
    const a = assessPassword(p);
    expect(a.score).toBe(0);
    expect(a.acceptable).toBe(false);
    expect(a.feedback).toContain('8 characters');
  });

  it.each([
    'password123',
    'Qwerty!2024',
    '12345678',
    'aaaaaaaaaaaa',
    'abcdefgh1234',
    'zyxw4321DCBA',
    'Summer2024!',
    'Hunter1988',
    'Monkey12345!',
  ])('flags common or patterned passwords as not acceptable (%j)', (p) =>
    expect(assessPassword(p).acceptable).toBe(false),
  );

  it.each(['correct horse battery staple', 'vK7#qP2!zR9m', 'плавно-синий-якорь-42'])(
    'accepts strong passwords (%j)',
    (p) => {
      const a = assessPassword(p);
      expect(a.acceptable).toBe(true);
      expect(a.score).toBeGreaterThanOrEqual(3);
    },
  );

  it('grows with length', () => {
    expect(assessPassword('mauve-otter-lamp').bits).toBeLessThan(assessPassword('mauve-otter-lamp-quietly').bits);
  });

  it('counts code points after NFKC like the KDF does', () => {
    // 8 emoji = 8 code points (16 UTF-16 units) → passes the length gate.
    expect(assessPassword('🔐🛡️🗝️🔑🔒🧩🎲🦉').feedback ?? '').not.toContain('8 characters');
  });
});
