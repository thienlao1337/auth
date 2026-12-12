import { describe, expect, it } from 'vitest';

import { EMPTY_FORM, formFromParams, validateManualEntry, type ManualEntryForm } from '../manualEntry';

const form = (patch: Partial<ManualEntryForm>): ManualEntryForm => ({
  ...EMPTY_FORM,
  issuer: 'GitHub',
  secret: 'JBSWY3DPEHPK3PXP',
  ...patch,
});

describe('validateManualEntry', () => {
  it('produces normalized TOTP params for a valid form', () => {
    const v = validateManualEntry(form({ secret: 'jbsw y3dp ehpk 3pxp', accountName: ' me@x.com ' }));
    expect(v.errors).toEqual({});
    expect(v.params).toEqual({
      type: 'totp',
      issuer: 'GitHub',
      accountName: 'me@x.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    expect(v.secretStatus).toEqual({ length: 16, bits: 80, weak: true });
  });

  it('points at the offending secret character (1-based) without echoing it', () => {
    const v = validateManualEntry(form({ secret: 'JBSW0Y3D' }));
    expect(v.errors.secret).toContain('Character 5');
    expect(v.params).toBeNull();
  });

  it.each([
    ['empty', '', 'Enter the secret'],
    ['truncated', 'JBSWY3DPE', 'incomplete'],
    ['bad padding', 'MZXQ===', 'padding'],
  ])('explains %s secrets', (_l, secret, message) => {
    expect(validateManualEntry(form({ secret })).errors.secret).toContain(message);
  });

  it('requires an issuer or account name (after stripping invisible characters)', () => {
    expect(validateManualEntry(form({ issuer: ' ​‮ ', accountName: '' })).errors.issuer).toBeDefined();
    expect(validateManualEntry(form({ issuer: '', accountName: 'me' })).errors).toEqual({});
  });

  it.each(['0', '301', '30.5', '-30', 'abc', ''])('rejects period %j', (period) => {
    expect(validateManualEntry(form({ period })).errors.period).toBeDefined();
  });

  it('keeps HOTP drafts from QR codes as HOTP and ignores the period field', () => {
    const v = validateManualEntry(form({ hotpCounter: 7, period: 'garbage' }));
    expect(v.params).toMatchObject({ type: 'hotp', counter: 7 });
  });

  it('formFromParams round-trips through validation', () => {
    const params = {
      type: 'totp',
      issuer: 'AWS',
      accountName: 'root',
      secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      algorithm: 'SHA256',
      digits: 8,
      period: 60,
    } as const;
    expect(validateManualEntry(formFromParams(params)).params).toEqual(params);
  });
});
