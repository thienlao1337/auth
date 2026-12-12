import { describe, expect, it } from 'vitest';

import { ScanDebouncer, interpretScan } from '../scanResult';

describe('interpretScan', () => {
  it('turns a valid otpauth URI into a draft with warnings', () => {
    const out = interpretScan('otpauth://totp/GitHub:me?secret=JBSWY3DPEHPK3PXP');
    expect(out.kind).toBe('account');
    if (out.kind === 'account') {
      expect(out.draft.params.issuer).toBe('GitHub');
      expect(out.draft.warnings.map((w) => w.code)).toEqual(['WEAK_SECRET']);
    }
  });

  it.each([
    ['https://example.com', 'not-otp'],
    ['WIFI:T:WPA;S:home;P:pw;;', 'not-otp'],
    ['otpauth-migration://offline?data=abc', 'migration-unsupported'],
    ['OTPAUTH-MIGRATION://offline?data=abc', 'migration-unsupported'],
    ['otpauth://totp/X:y?secret=0000', 'invalid'],
  ])('%s → %s', (data, kind) => {
    expect(interpretScan(data).kind).toBe(kind);
  });
});

describe('ScanDebouncer', () => {
  it('accepts once, blocks while busy, then suppresses the same code for the cooldown', () => {
    const d = new ScanDebouncer(2_000);
    expect(d.accept('A', 0)).toBe(true);
    expect(d.accept('A', 10)).toBe(false);
    expect(d.accept('B', 10)).toBe(false); // busy
    d.release(100);
    expect(d.accept('A', 1_000)).toBe(false); // cooldown since release
    expect(d.accept('B', 1_000)).toBe(true);
    d.release(1_000);
    expect(d.accept('A', 3_000)).toBe(true);
  });
});
