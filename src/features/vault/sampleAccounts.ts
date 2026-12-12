/**
 * Demo mode: realistic-looking accounts built from PUBLIC test secrets, so
 * reviewers can try live countdowns, search and backup export without QR
 * codes — and can cross-check the codes with any RFC-compliant tool:
 *
 *   RFC 6238 Appendix B seeds (SHA-1 / SHA-256 / SHA-512) and the RFC 4226
 *   Appendix D seed (HOTP: counter 0 → 755224, 1 → 287082, …).
 *
 * These secrets are published in the RFCs. Never use them for real accounts.
 */
import type { RandomBytes } from '@/core/crypto/aead';
import { encodeBase32 } from '@/core/crypto/base32';
import type { OtpAccountParams } from '@/core/crypto/types';
import { utf8Encode } from '@/core/crypto/utf8';
import { createAccountId, type VaultAccount, type VaultData } from '@/core/storage/vaultSchema';
import { applyImport, type ImportResult } from '@/features/backup/applyImport';

const seed = (ascii: string) => encodeBase32(utf8Encode(ascii));

export const RFC6238_SHA1_SECRET = seed('12345678901234567890');
export const RFC6238_SHA256_SECRET = seed('12345678901234567890123456789012');
export const RFC6238_SHA512_SECRET = seed('1234567890123456789012345678901234567890123456789012345678901234');
/** The example secret from Google's Key URI Format documentation. */
export const KEY_URI_EXAMPLE_SECRET = 'JBSWY3DPEHPK3PXP';

export const SAMPLE_ACCOUNTS: readonly OtpAccountParams[] = [
  {
    type: 'totp',
    issuer: 'GitHub',
    accountName: 'octocat (demo)',
    secret: RFC6238_SHA1_SECRET,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  },
  {
    type: 'totp',
    issuer: 'AWS Root',
    accountName: 'root@example.com (demo)',
    secret: RFC6238_SHA1_SECRET,
    algorithm: 'SHA1',
    digits: 8,
    period: 30,
  },
  {
    type: 'totp',
    issuer: 'Cloudflare',
    accountName: 'admin@example.com (demo)',
    secret: RFC6238_SHA256_SECRET,
    algorithm: 'SHA256',
    digits: 6,
    period: 30,
  },
  {
    type: 'totp',
    issuer: 'Proton',
    accountName: 'alice@example.com (demo)',
    secret: RFC6238_SHA512_SECRET,
    algorithm: 'SHA512',
    digits: 6,
    period: 30,
  },
  {
    type: 'totp',
    issuer: 'Google',
    accountName: 'Key URI example (demo)',
    secret: KEY_URI_EXAMPLE_SECRET,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  },
  {
    type: 'totp',
    issuer: 'Corporate VPN',
    accountName: '60-second codes (demo)',
    secret: RFC6238_SHA1_SECRET,
    algorithm: 'SHA1',
    digits: 6,
    period: 60,
  },
  {
    type: 'hotp',
    issuer: 'YubiKey',
    accountName: 'Counter-based HOTP (demo)',
    secret: RFC6238_SHA1_SECRET,
    algorithm: 'SHA1',
    digits: 6,
    counter: 0,
  },
];

export function buildSampleVault(randomBytes: RandomBytes, now: number): VaultData {
  const accounts: VaultAccount[] = SAMPLE_ACCOUNTS.map((params, i) => ({
    ...params,
    id: createAccountId(randomBytes),
    createdAt: now + i,
  }));
  return { schemaVersion: 1, accounts };
}

/** Merge the demo accounts into `current`; re-running it adds nothing (duplicates are skipped). */
export function mergeSampleAccounts(current: VaultData, randomBytes: RandomBytes, now: number): ImportResult {
  return applyImport(current, buildSampleVault(randomBytes, now), 'merge', randomBytes);
}
