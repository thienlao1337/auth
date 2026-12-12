import { describe, expect, it } from 'vitest';

import {
  MAX_ACCOUNTS,
  VaultSchemaError,
  createAccountId,
  decodeVaultData,
  encodeVaultData,
  parseVaultData,
} from '../vaultSchema';
import { makeAccount, makeHotpAccount, randomBytes, vaultOf } from './fakes';

describe('parseVaultData', () => {
  it('accepts a valid TOTP + HOTP vault and round-trips through bytes', () => {
    const vault = vaultOf(makeAccount(), makeHotpAccount(3));
    expect(decodeVaultData(encodeVaultData(vault))).toEqual(vault);
  });

  it('canonicalizes secrets and drops unknown / prototype-polluting fields', () => {
    const raw = JSON.parse(JSON.stringify(vaultOf(makeAccount({ secret: 'gezd gnbv gy3t qojq gezd gnbv gy3t qojq' }))));
    raw.accounts[0].extra = 'ignored';
    raw.accounts[0]['__proto__'] = { isAdmin: true };
    const parsed = parseVaultData(raw);
    const account = parsed.accounts[0] as unknown as Record<string, unknown>;
    expect(account.secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(account).not.toHaveProperty('extra');
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
    expect(Object.getPrototypeOf(account)).toBe(Object.prototype);
  });

  const bad: [string, (a: Record<string, unknown>) => void][] = [
    ['bad id', (a) => (a.id = 'not-hex')],
    ['negative createdAt', (a) => (a.createdAt = -1)],
    ['invalid secret', (a) => (a.secret = 'NOT-BASE32!')],
    ['empty secret', (a) => (a.secret = '')],
    ['digits 7', (a) => (a.digits = 7)],
    ['algorithm MD5', (a) => (a.algorithm = 'MD5')],
    ['period 0', (a) => (a.period = 0)],
    ['unknown type', (a) => (a.type = 'steam')],
    ['hotp without counter', (a) => (a.type = 'hotp')],
    ['issuer too long', (a) => (a.issuer = 'x'.repeat(257))],
    ['no issuer and no account', (a) => ((a.issuer = ''), (a.accountName = ' '))],
    ['issuer not a string', (a) => (a.issuer = 42)],
  ];

  it.each(bad)('rejects account with %s', (_label, mutate) => {
    const raw = JSON.parse(JSON.stringify(vaultOf(makeAccount())));
    mutate(raw.accounts[0]);
    expect(() => parseVaultData(raw)).toThrow(VaultSchemaError);
  });

  it.each([
    ['null', null],
    ['array', []],
    ['wrong schemaVersion', { schemaVersion: 2, accounts: [] }],
    ['accounts not array', { schemaVersion: 1, accounts: {} }],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseVaultData(raw)).toThrow(VaultSchemaError);
  });

  it('rejects duplicate ids and oversized vaults', () => {
    const a = makeAccount();
    expect(() => parseVaultData(vaultOf(a, { ...a }))).toThrow(/Duplicate/);
    expect(() => parseVaultData({ schemaVersion: 1, accounts: new Array(MAX_ACCOUNTS + 1).fill(a) })).toThrow(
      /Too many/,
    );
  });

  it('rejects invalid UTF-8 / JSON payload bytes', () => {
    expect(() => decodeVaultData(Uint8Array.from([0xff, 0xfe]))).toThrow(VaultSchemaError);
    expect(() => decodeVaultData(new TextEncoder().encode('{nope'))).toThrow(VaultSchemaError);
  });
});

describe('createAccountId', () => {
  it('produces unique 128-bit hex ids', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => createAccountId(randomBytes)));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
  });
});
