import { describe, expect, it } from 'vitest';

import { generateHotp } from '@/core/crypto/hotp';
import { decodeBase32 } from '@/core/crypto/base32';
import { generateCode } from '@/core/crypto/otp';
import { accountFingerprint, EMPTY_VAULT, parseVaultData } from '@/core/storage/vaultSchema';
import { randomBytes } from '@/core/storage/__tests__/fakes';

import {
  buildSampleVault,
  mergeSampleAccounts,
  RFC6238_SHA1_SECRET,
  RFC6238_SHA256_SECRET,
  RFC6238_SHA512_SECRET,
  SAMPLE_ACCOUNTS,
} from '../sampleAccounts';

const find = (issuer: string) => {
  const a = SAMPLE_ACCOUNTS.find((x) => x.issuer === issuer);
  if (!a) throw new Error(issuer);
  return a;
};

describe('sample accounts', () => {
  it('use the exact RFC seeds', () => {
    expect(RFC6238_SHA1_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(decodeBase32(RFC6238_SHA256_SECRET)).toHaveLength(32);
    expect(decodeBase32(RFC6238_SHA512_SECRET)).toHaveLength(64);
  });

  // RFC 6238 Appendix B, T = 59 s.
  it.each([
    ['GitHub', '287082'],
    ['AWS Root', '94287082'],
    ['Cloudflare', '119246'],
    ['Proton', '693936'],
  ])('%s reproduces the RFC 6238 vector at T=59', (issuer, code) => {
    expect(generateCode(find(issuer), 59_000)).toBe(code);
  });

  it('YubiKey HOTP reproduces RFC 4226 counter 0 (755224)', () => {
    const y = find('YubiKey');
    expect(y.type).toBe('hotp');
    expect(generateHotp(decodeBase32(y.secret), 0)).toBe('755224');
  });

  it('are all distinct, clearly marked as demo, and include a 60 s period', () => {
    expect(new Set(SAMPLE_ACCOUNTS.map(accountFingerprint)).size).toBe(SAMPLE_ACCOUNTS.length);
    expect(SAMPLE_ACCOUNTS.every((a) => a.accountName.includes('(demo)'))).toBe(true);
    expect(SAMPLE_ACCOUNTS.some((a) => a.type === 'totp' && a.period === 60)).toBe(true);
  });

  it('build a schema-valid vault with unique ids', () => {
    const v = buildSampleVault(randomBytes, 1_000);
    expect(parseVaultData(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(new Set(v.accounts.map((a) => a.id)).size).toBe(v.accounts.length);
  });

  it('loading twice via merge adds nothing the second time', () => {
    const first = mergeSampleAccounts(EMPTY_VAULT, randomBytes, 1);
    expect(first.summary.added).toBe(SAMPLE_ACCOUNTS.length);
    const second = mergeSampleAccounts(first.data, randomBytes, 2);
    expect(second.summary).toMatchObject({ added: 0, duplicatesSkipped: SAMPLE_ACCOUNTS.length });
    expect(second.data.accounts).toHaveLength(SAMPLE_ACCOUNTS.length);
  });
});
