import { describe, expect, it } from 'vitest';

import { base64ToBytes, bytesToBase64 } from '../base64';
import {
  BACKUP_FORMAT,
  BackupError,
  DEFAULT_PBKDF2_ITERATIONS,
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  decryptBackup,
  encryptBackup,
  inspectBackup,
  type BackupErrorCode,
} from '../backupCrypto';
import { utf8Decode, utf8Encode } from '../utf8';

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
// The floor keeps the suite fast (~130 ms/derivation in Node) while still
// exercising the real code path; one test covers the production default.
const FAST = { randomBytes, iterations: MIN_PBKDF2_ITERATIONS };
const PASSWORD = 'correct horse battery staple';
const PAYLOAD = utf8Encode(JSON.stringify({ hello: 'vault', n: 42 }));

type Envelope = {
  format: string;
  version: number;
  kdf: { name: string; iterations: number; salt: string };
  cipher: { name: string; iv: string };
  ciphertext: string;
};

async function makeBackup(): Promise<Envelope> {
  return JSON.parse(await encryptBackup(PAYLOAD, PASSWORD, FAST)) as Envelope;
}

async function expectBackupError(promise: Promise<unknown>, code: BackupErrorCode): Promise<void> {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof BackupError && e.code === code);
}

function flipByte(b64: string, index: number): string {
  const bytes = base64ToBytes(b64);
  bytes[index] = (bytes[index] as number) ^ 0x01;
  return bytesToBase64(bytes);
}

describe('backup round-trip', () => {
  it('decrypts with the right password', async () => {
    const file = await encryptBackup(PAYLOAD, PASSWORD, FAST);
    expect(await decryptBackup(file, PASSWORD)).toEqual(PAYLOAD);
  });

  it('writes a self-describing, versioned envelope with no plaintext leakage', async () => {
    const file = await encryptBackup(PAYLOAD, PASSWORD, FAST);
    const env = JSON.parse(file) as Envelope;
    expect(env).toMatchObject({
      format: BACKUP_FORMAT,
      version: 1,
      kdf: { name: 'PBKDF2-HMAC-SHA256', iterations: MIN_PBKDF2_ITERATIONS },
      cipher: { name: 'AES-256-GCM' },
    });
    expect(base64ToBytes(env.kdf.salt)).toHaveLength(16);
    expect(base64ToBytes(env.cipher.iv)).toHaveLength(12);
    expect(base64ToBytes(env.ciphertext)).toHaveLength(PAYLOAD.length + 16);
    expect(file).not.toContain('vault');
    expect(file).not.toContain(PASSWORD);
  });

  it('uses a fresh salt and IV for every export', async () => {
    const [a, b] = await Promise.all([makeBackup(), makeBackup()]);
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it(`defaults to ${DEFAULT_PBKDF2_ITERATIONS.toLocaleString('en')} PBKDF2 iterations`, async () => {
    const file = await encryptBackup(PAYLOAD, PASSWORD, { randomBytes });
    expect(inspectBackup(file).iterations).toBe(DEFAULT_PBKDF2_ITERATIONS);
    expect(utf8Decode(await decryptBackup(file, PASSWORD))).toBe(utf8Decode(PAYLOAD));
  });

  it('normalizes passwords (NFKC): composed and decomposed "é" open the same backup', async () => {
    const composed = 'mot de passe été';
    const decomposed = 'mot de passe été';
    const file = await encryptBackup(PAYLOAD, composed, FAST);
    expect(await decryptBackup(file, decomposed)).toEqual(PAYLOAD);
  });
});

describe('wrong password', () => {
  it.each(['wrong password', `${PASSWORD} `, PASSWORD.toUpperCase(), ''])(
    'rejects %j with WRONG_PASSWORD_OR_CORRUPTED',
    async (attempt) => {
      const file = await encryptBackup(PAYLOAD, PASSWORD, FAST);
      await expectBackupError(decryptBackup(file, attempt), 'WRONG_PASSWORD_OR_CORRUPTED');
    },
  );
});

describe('tamper detection (GCM tag covers ciphertext AND header)', () => {
  const cases: [string, (e: Envelope) => void][] = [
    ['first ciphertext byte flipped', (e) => (e.ciphertext = flipByte(e.ciphertext, 0))],
    ['last tag byte flipped', (e) => (e.ciphertext = flipByte(e.ciphertext, base64ToBytes(e.ciphertext).length - 1))],
    ['ciphertext truncated', (e) => (e.ciphertext = bytesToBase64(base64ToBytes(e.ciphertext).slice(0, -1)))],
    ['ciphertext extended', (e) => (e.ciphertext = bytesToBase64(new Uint8Array([...base64ToBytes(e.ciphertext), 0])))],
    ['tag stripped entirely', (e) => (e.ciphertext = bytesToBase64(base64ToBytes(e.ciphertext).slice(0, -16)))],
    ['salt modified', (e) => (e.kdf.salt = flipByte(e.kdf.salt, 3))],
    ['IV modified', (e) => (e.cipher.iv = flipByte(e.cipher.iv, 0))],
    ['iterations raised (still in range)', (e) => (e.kdf.iterations += 1)],
  ];

  it.each(cases)('%s → WRONG_PASSWORD_OR_CORRUPTED', async (_label, mutate) => {
    const env = await makeBackup();
    mutate(env);
    await expectBackupError(decryptBackup(JSON.stringify(env), PASSWORD), 'WRONG_PASSWORD_OR_CORRUPTED');
  });

  it('wrong password and tampering are indistinguishable (no oracle)', async () => {
    const file = await encryptBackup(PAYLOAD, PASSWORD, FAST);
    const env = JSON.parse(file) as Envelope;
    env.ciphertext = flipByte(env.ciphertext, 5);
    const errors = await Promise.allSettled([
      decryptBackup(file, 'nope-nope'),
      decryptBackup(JSON.stringify(env), PASSWORD),
    ]);
    const messages = errors.map((r) => (r.status === 'rejected' ? (r.reason as Error).message : 'ok'));
    expect(messages[0]).toBe(messages[1]);
  });
});

describe('header validation happens BEFORE the expensive key derivation', () => {
  const fastFail: [string, (e: Envelope) => void, BackupErrorCode][] = [
    ['iterations lowered below the floor (downgrade)', (e) => (e.kdf.iterations = 1_000), 'INVALID_PARAMETERS'],
    ['iterations absurdly high (DoS)', (e) => (e.kdf.iterations = MAX_PBKDF2_ITERATIONS + 1), 'INVALID_PARAMETERS'],
    ['iterations not an integer', (e) => (e.kdf.iterations = 100_000.5), 'INVALID_PARAMETERS'],
    ['unknown KDF', (e) => (e.kdf.name = 'MD5-LOL'), 'INVALID_PARAMETERS'],
    ['unknown cipher', (e) => (e.cipher.name = 'AES-128-ECB'), 'INVALID_PARAMETERS'],
    ['short salt', (e) => (e.kdf.salt = bytesToBase64(new Uint8Array(8))), 'INVALID_PARAMETERS'],
    ['long IV', (e) => (e.cipher.iv = bytesToBase64(new Uint8Array(16))), 'INVALID_PARAMETERS'],
    ['non-canonical base64', (e) => (e.ciphertext = `${e.ciphertext}\n`), 'NOT_A_BACKUP'],
    ['future version', (e) => (e.version = 2), 'UNSUPPORTED_VERSION'],
    ['foreign format', (e) => (e.format = 'aegis'), 'NOT_A_BACKUP'],
  ];

  it.each(fastFail)('%s → %s', async (_label, mutate, code) => {
    const env = await makeBackup();
    mutate(env);
    const start = performance.now();
    await expectBackupError(decryptBackup(JSON.stringify(env), PASSWORD), code);
    expect(performance.now() - start).toBeLessThan(50); // no PBKDF2 was run
  });

  it.each([
    ['empty file', ''],
    ['not JSON', 'definitely not json'],
    ['JSON array', '[]'],
    ['JSON null', 'null'],
    ['an otpauth URI', 'otpauth://totp/X:y?secret=ABC'],
  ])('rejects %s as NOT_A_BACKUP', async (_label, contents) => {
    await expectBackupError(decryptBackup(contents, PASSWORD), 'NOT_A_BACKUP');
  });

  it('rejects files larger than the cap without parsing them', async () => {
    await expectBackupError(decryptBackup(' '.repeat(5 * 1024 * 1024 + 1), PASSWORD), 'FILE_TOO_LARGE');
  });
});

describe('export-side policy', () => {
  it.each(['', 'short', '1234567', 'ééééééé'])('refuses weak password %j', async (pw) => {
    await expectBackupError(encryptBackup(PAYLOAD, pw, FAST), 'WEAK_PASSWORD');
  });

  it('counts code points, not UTF-16 units (8 emoji is 8 characters)', async () => {
    const file = await encryptBackup(PAYLOAD, '🔐'.repeat(8), FAST);
    expect(await decryptBackup(file, '🔐'.repeat(8))).toEqual(PAYLOAD);
  });

  it('refuses to write below-floor or above-cap iteration counts', async () => {
    await expectBackupError(encryptBackup(PAYLOAD, PASSWORD, { randomBytes, iterations: 10 }), 'INVALID_PARAMETERS');
    await expectBackupError(
      encryptBackup(PAYLOAD, PASSWORD, { randomBytes, iterations: MAX_PBKDF2_ITERATIONS + 1 }),
      'INVALID_PARAMETERS',
    );
  });
});
