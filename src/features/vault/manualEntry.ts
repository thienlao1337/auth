/**
 * Manual Entry form model + validation (pure, UI-agnostic).
 * Runs on every keystroke for live feedback, and once more on submit.
 */
import { validateBase32Secret } from '@/core/crypto/base32';
import { MAX_LABEL_LENGTH, stripUnsafeDisplayChars } from '@/core/crypto/otpauthParser';
import {
  DEFAULT_ALGORITHM,
  DEFAULT_DIGITS,
  DEFAULT_PERIOD,
  MAX_PERIOD,
  MIN_PERIOD,
  type HashAlgorithm,
  type OtpAccountParams,
  type OtpDigits,
} from '@/core/crypto/types';

export interface ManualEntryForm {
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: HashAlgorithm;
  digits: OtpDigits;
  /** Text field value; parsed on validation. */
  period: string;
  /** Set when the form was prefilled from an HOTP QR code; manual entry itself is TOTP-only. */
  hotpCounter: number | null;
}

export type FormField = 'issuer' | 'accountName' | 'secret' | 'period';

export interface SecretStatus {
  /** Characters typed (excluding spaces), for a "32 chars · 160-bit" hint. */
  length: number;
  bits: number;
  weak: boolean;
}

export interface ManualEntryValidation {
  errors: Partial<Record<FormField, string>>;
  secretStatus: SecretStatus | null;
  /** Non-null only when the form is fully valid. */
  params: OtpAccountParams | null;
}

export const EMPTY_FORM: ManualEntryForm = {
  issuer: '',
  accountName: '',
  secret: '',
  algorithm: DEFAULT_ALGORITHM,
  digits: DEFAULT_DIGITS,
  period: String(DEFAULT_PERIOD),
  hotpCounter: null,
};

export function formFromParams(p: OtpAccountParams): ManualEntryForm {
  return {
    issuer: p.issuer,
    accountName: p.accountName,
    secret: p.secret,
    algorithm: p.algorithm,
    digits: p.digits,
    period: p.type === 'totp' ? String(p.period) : String(DEFAULT_PERIOD),
    hotpCounter: p.type === 'hotp' ? p.counter : null,
  };
}

function secretError(form: ManualEntryForm): { error?: string; status: SecretStatus | null; normalized?: string } {
  if (form.secret.trim() === '') return { error: 'Enter the secret key shown by the service.', status: null };
  const result = validateBase32Secret(form.secret);
  if (!result.valid) {
    const { code, position } = result.error;
    switch (code) {
      case 'INVALID_CHARACTER':
        return {
          error: `Character ${(position ?? 0) + 1} is not allowed. Secrets use letters A–Z and digits 2–7 (never 0, 1, 8 or 9).`,
          status: null,
        };
      case 'INVALID_LENGTH':
        return { error: 'This secret looks incomplete — check for a missing or extra character.', status: null };
      case 'INVALID_PADDING':
        return { error: 'The "=" padding at the end is not correct. You can delete it.', status: null };
      case 'EMPTY':
        return { error: 'Enter the secret key shown by the service.', status: null };
    }
  }
  return {
    status: { length: result.normalized.length, bits: result.byteLength * 8, weak: result.weak },
    normalized: result.normalized,
  };
}

export function validateManualEntry(form: ManualEntryForm): ManualEntryValidation {
  const errors: ManualEntryValidation['errors'] = {};

  const issuer = stripUnsafeDisplayChars(form.issuer);
  const accountName = stripUnsafeDisplayChars(form.accountName);
  if (issuer === '' && accountName === '') errors.issuer = 'Enter the service name or the account name.';
  if (issuer.length > MAX_LABEL_LENGTH) errors.issuer = `At most ${MAX_LABEL_LENGTH} characters.`;
  if (accountName.length > MAX_LABEL_LENGTH) errors.accountName = `At most ${MAX_LABEL_LENGTH} characters.`;

  const secret = secretError(form);
  if (secret.error !== undefined) errors.secret = secret.error;

  let period = DEFAULT_PERIOD;
  if (form.hotpCounter === null) {
    period = /^\d{1,4}$/.test(form.period.trim()) ? Number(form.period.trim()) : Number.NaN;
    if (!(period >= MIN_PERIOD && period <= MAX_PERIOD)) {
      errors.period = `Use a whole number of seconds from ${MIN_PERIOD} to ${MAX_PERIOD} (usually 30).`;
    }
  }

  const valid = Object.keys(errors).length === 0 && secret.normalized !== undefined;
  let params: OtpAccountParams | null = null;
  if (valid && secret.normalized !== undefined) {
    const base = { issuer, accountName, secret: secret.normalized, algorithm: form.algorithm, digits: form.digits };
    params =
      form.hotpCounter === null
        ? { ...base, type: 'totp', period }
        : { ...base, type: 'hotp', counter: form.hotpCounter };
  }
  return { errors, secretStatus: secret.status, params };
}
