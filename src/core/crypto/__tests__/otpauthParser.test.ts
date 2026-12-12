import { describe, expect, it } from 'vitest';

import { generateCode, formatCode } from '../otp';
import {
  MAX_URI_LENGTH,
  buildOtpauthUri,
  parseOtpauthUri,
  type OtpauthErrorCode,
  type ParseResult,
} from '../otpauthParser';
import type { OtpAccountParams } from '../types';

const SECRET = 'JBSWY3DPEHPK3PXP';
const STRONG_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // 160-bit RFC seed

function expectOk(result: ParseResult): Extract<ParseResult, { ok: true }> {
  if (!result.ok) throw new Error(`Expected success, got ${result.error.code}: ${result.error.message}`);
  return result;
}

function expectError(uri: string, code: OtpauthErrorCode): void {
  const result = parseOtpauthUri(uri);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

describe('parseOtpauthUri — valid formats', () => {
  it('parses the canonical Google Authenticator example with defaults applied', () => {
    const { account, warnings } = expectOk(
      parseOtpauthUri(`otpauth://totp/Example:alice@google.com?secret=${SECRET}&issuer=Example`),
    );
    expect(account).toEqual({
      type: 'totp',
      issuer: 'Example',
      accountName: 'alice@google.com',
      secret: SECRET,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    expect(warnings.map((w) => w.code)).toEqual(['WEAK_SECRET']); // 80-bit demo secret
  });

  it('legacy: issuer only in the label prefix', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://totp/GitHub:octocat?secret=${STRONG_SECRET}`));
    expect(account.issuer).toBe('GitHub');
    expect(account.accountName).toBe('octocat');
  });

  it('legacy: issuer only in the query parameter', () => {
    const { account } = expectOk(
      parseOtpauthUri(`otpauth://totp/octocat@github.com?secret=${STRONG_SECRET}&issuer=GitHub`),
    );
    expect(account.issuer).toBe('GitHub');
    expect(account.accountName).toBe('octocat@github.com');
  });

  it('no issuer at all: account only', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://totp/alice?secret=${STRONG_SECRET}`));
    expect(account.issuer).toBe('');
    expect(account.accountName).toBe('alice');
  });

  it('handles %3A-encoded separator and %20 spaces around it', () => {
    const { account } = expectOk(
      parseOtpauthUri(`otpauth://totp/ACME%20Co%3A%20john.doe%40email.com?secret=${STRONG_SECRET}&issuer=ACME%20Co`),
    );
    expect(account.issuer).toBe('ACME Co');
    expect(account.accountName).toBe('john.doe@email.com');
  });

  it('treats "+" as space in the issuer parameter only', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://totp/a+b?secret=${STRONG_SECRET}&issuer=Big+Corp`));
    expect(account.issuer).toBe('Big Corp');
    expect(account.accountName).toBe('a+b');
  });

  it('splits on the first colon only (accounts may contain colons)', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://totp/AWS:arn:aws:iam::1234:root?secret=${STRONG_SECRET}`));
    expect(account.issuer).toBe('AWS');
    expect(account.accountName).toBe('arn:aws:iam::1234:root');
  });

  it('is case-insensitive for scheme, type, parameter names and algorithm', () => {
    const { account } = expectOk(
      parseOtpauthUri(`OTPAUTH://TOTP/X:y?SECRET=${STRONG_SECRET}&Algorithm=sha512&DIGITS=8`),
    );
    expect(account.algorithm).toBe('SHA512');
    expect(account.digits).toBe(8);
  });

  it('accepts SHA-256 spelling and custom period', () => {
    const { account } = expectOk(
      parseOtpauthUri(`otpauth://totp/X:y?secret=${STRONG_SECRET}&algorithm=SHA-256&period=60`),
    );
    expect(account).toMatchObject({ type: 'totp', algorithm: 'SHA256', period: 60 });
  });

  it('normalizes lower-case, spaced, padded secrets to canonical Base32', () => {
    const { account } = expectOk(
      parseOtpauthUri('otpauth://totp/X:y?secret=gezd%20gnbv%20gy3t%20qojq%20gezd%20gnbv%20ge%3D%3D%3D%3D%3D%3D'),
    );
    expect(account.secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGE');
  });

  it('parses HOTP with a counter', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://hotp/Svc:me?secret=${STRONG_SECRET}&counter=42`));
    expect(account).toMatchObject({ type: 'hotp', counter: 42 });
    expect(account).not.toHaveProperty('period');
  });

  it('ignores unknown parameters (image, color, …), fragments and surrounding whitespace', () => {
    const { account } = expectOk(
      parseOtpauthUri(
        `  otpauth://totp/X:y?secret=${STRONG_SECRET}&image=https%3A%2F%2Fexample.com%2Flogo.png&&#frag \n`,
      ),
    );
    expect(account.issuer).toBe('X');
  });

  it('accepts an empty account name when an issuer exists', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://totp/?secret=${STRONG_SECRET}&issuer=Solo`));
    expect(account).toMatchObject({ issuer: 'Solo', accountName: '' });
  });
});

describe('parseOtpauthUri — warnings', () => {
  it('prefers the issuer parameter on mismatch and warns', () => {
    const result = expectOk(parseOtpauthUri(`otpauth://totp/Google:alice?secret=${STRONG_SECRET}&issuer=Evil`));
    expect(result.account.issuer).toBe('Evil');
    expect(result.warnings.map((w) => w.code)).toContain('ISSUER_MISMATCH');
  });

  it('does not warn when label and parameter differ only by case', () => {
    const result = expectOk(parseOtpauthUri(`otpauth://totp/github:alice?secret=${STRONG_SECRET}&issuer=GitHub`));
    expect(result.warnings).toEqual([]);
  });

  it('strips bidi overrides / zero-width chars used for issuer spoofing', () => {
    const result = expectOk(
      parseOtpauthUri(`otpauth://totp/%E2%80%AEbuhtiG%E2%80%8B:al%00ice?secret=${STRONG_SECRET}`),
    );
    expect(result.account.issuer).toBe('buhtiG');
    expect(result.account.accountName).toBe('alice');
    expect(result.warnings.map((w) => w.code)).toEqual(['SANITIZED_LABEL']);
  });
});

describe('parseOtpauthUri — malformed / hostile input', () => {
  it.each<[string, string, OtpauthErrorCode]>([
    ['empty string', '', 'INVALID_SCHEME'],
    ['http URL', 'https://github.com/login', 'INVALID_SCHEME'],
    ['missing //', `otpauth:totp/X:y?secret=${STRONG_SECRET}`, 'INVALID_SCHEME'],
    ['unknown type', `otpauth://motp/X:y?secret=${STRONG_SECRET}`, 'UNSUPPORTED_TYPE'],
    ['Google migration payload', 'otpauth-migration://offline?data=CjEKCkhlbGxv', 'INVALID_SCHEME'],
    ['no label and no issuer', `otpauth://totp/?secret=${STRONG_SECRET}`, 'MISSING_LABEL'],
    ['no path at all', `otpauth://totp?secret=${STRONG_SECRET}`, 'MISSING_LABEL'],
    ['missing secret', 'otpauth://totp/X:y?issuer=X', 'MISSING_SECRET'],
    ['empty secret', 'otpauth://totp/X:y?secret=&issuer=X', 'MISSING_SECRET'],
    ['secret with invalid chars', 'otpauth://totp/X:y?secret=JBSW0Y3DP1', 'INVALID_SECRET'],
    ['secret with impossible length', 'otpauth://totp/X:y?secret=ABC', 'INVALID_SECRET'],
    ['bad percent-encoding in label', `otpauth://totp/X%E0%A4%A:y?secret=${STRONG_SECRET}`, 'MALFORMED_ENCODING'],
    ['bad percent-encoding in secret', 'otpauth://totp/X:y?secret=%ZZ', 'MALFORMED_ENCODING'],
    ['duplicate secret', `otpauth://totp/X:y?secret=${STRONG_SECRET}&secret=${SECRET}`, 'DUPLICATE_PARAMETER'],
    ['duplicate, case-varied', `otpauth://totp/X:y?secret=${STRONG_SECRET}&Secret=${SECRET}`, 'DUPLICATE_PARAMETER'],
    ['MD5 algorithm', `otpauth://totp/X:y?secret=${STRONG_SECRET}&algorithm=MD5`, 'UNSUPPORTED_ALGORITHM'],
    ['7 digits', `otpauth://totp/X:y?secret=${STRONG_SECRET}&digits=7`, 'UNSUPPORTED_DIGITS'],
    ['digits with junk', `otpauth://totp/X:y?secret=${STRONG_SECRET}&digits=6abc`, 'UNSUPPORTED_DIGITS'],
    ['period 0', `otpauth://totp/X:y?secret=${STRONG_SECRET}&period=0`, 'INVALID_PERIOD'],
    ['negative period', `otpauth://totp/X:y?secret=${STRONG_SECRET}&period=-30`, 'INVALID_PERIOD'],
    ['fractional period', `otpauth://totp/X:y?secret=${STRONG_SECRET}&period=30.5`, 'INVALID_PERIOD'],
    ['huge period', `otpauth://totp/X:y?secret=${STRONG_SECRET}&period=86400`, 'INVALID_PERIOD'],
    ['hex period', `otpauth://totp/X:y?secret=${STRONG_SECRET}&period=0x1e`, 'INVALID_PERIOD'],
    ['HOTP without counter', `otpauth://hotp/X:y?secret=${STRONG_SECRET}`, 'MISSING_COUNTER'],
    ['HOTP negative counter', `otpauth://hotp/X:y?secret=${STRONG_SECRET}&counter=-1`, 'INVALID_COUNTER'],
    ['HOTP counter > 2^53', `otpauth://hotp/X:y?secret=${STRONG_SECRET}&counter=9007199254740993`, 'INVALID_COUNTER'],
  ])('%s → %s', (_label, uri, code) => {
    expectError(uri, code);
  });

  it('rejects payloads longer than MAX_URI_LENGTH', () => {
    const uri = `otpauth://totp/X:y?secret=${STRONG_SECRET}&pad=${'A'.repeat(MAX_URI_LENGTH)}`;
    expectError(uri, 'URI_TOO_LONG');
  });

  it('rejects absurdly long labels', () => {
    expectError(`otpauth://totp/${'A'.repeat(300)}:y?secret=${STRONG_SECRET}`, 'LABEL_TOO_LONG');
  });

  it('error messages never contain the secret', () => {
    const result = parseOtpauthUri('otpauth://totp/X:y?secret=SUPERSECRET0VALUE');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).not.toMatch(/SUPERSECRET/i);
  });
});

describe('buildOtpauthUri ↔ parseOtpauthUri round-trip', () => {
  const accounts: OtpAccountParams[] = [
    {
      type: 'totp',
      issuer: 'GitHub',
      accountName: 'octocat',
      secret: STRONG_SECRET,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    },
    {
      type: 'totp',
      issuer: 'AT&T: Wireless',
      accountName: 'Jöhn Dœ+1@x.com',
      secret: STRONG_SECRET,
      algorithm: 'SHA512',
      digits: 8,
      period: 60,
    },
    { type: 'totp', issuer: '', accountName: 'no-issuer', secret: SECRET, algorithm: 'SHA256', digits: 6, period: 30 },
    {
      type: 'totp',
      issuer: '',
      accountName: 'arn:aws:iam::1:root',
      secret: STRONG_SECRET,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    },
    {
      type: 'hotp',
      issuer: 'Yubi',
      accountName: 'key',
      secret: STRONG_SECRET,
      algorithm: 'SHA1',
      digits: 6,
      counter: 7,
    },
  ];

  it.each(accounts)('round-trips $issuer / $accountName', (account) => {
    expect(expectOk(parseOtpauthUri(buildOtpauthUri(account))).account).toEqual(account);
  });
});

describe('generateCode — account-level facade', () => {
  it('generates RFC-correct codes from a parsed URI', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://totp/RFC:6238?secret=${STRONG_SECRET}&digits=8`));
    expect(generateCode(account, 59_000)).toBe('94287082');
  });

  it('uses the stored counter for HOTP', () => {
    const { account } = expectOk(parseOtpauthUri(`otpauth://hotp/RFC:4226?secret=${STRONG_SECRET}&counter=9`));
    expect(generateCode(account, 0)).toBe('520489');
  });

  it('formats codes in two groups for readability', () => {
    expect(formatCode('123456')).toBe('123 456');
    expect(formatCode('12345678')).toBe('1234 5678');
  });
});
