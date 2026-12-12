/**
 * Strict parser / serializer for Key URI Format (`otpauth://`) as used by
 * Google Authenticator and every mainstream issuer:
 *
 *   otpauth://TYPE/LABEL?PARAMETERS
 *   LABEL = [ISSUER (":" | "%3A") *SPACE] ACCOUNT
 *
 * Why hand-rolled instead of `new URL()`:
 *   1. React Native's URL polyfill is incomplete and differs from browsers for
 *      non-hierarchical custom schemes — parsing must be deterministic.
 *   2. QR payloads are attacker-controlled input. We want explicit decisions
 *      for every ambiguity (duplicate params, bidi spoofing, huge payloads)
 *      instead of whatever a general-purpose URL parser happens to do.
 *
 * The parser never throws: it returns a discriminated `ParseResult` so callers
 * (QR scanner, deep links, imports) must handle failure explicitly.
 */
import { MIN_RECOMMENDED_SECRET_BYTES, normalizeBase32 } from './base32';
import { Base32Error } from './errors';
import {
  DEFAULT_ALGORITHM,
  DEFAULT_DIGITS,
  DEFAULT_PERIOD,
  MAX_PERIOD,
  MIN_PERIOD,
  isHashAlgorithm,
  type HashAlgorithm,
  type OtpAccountParams,
  type OtpDigits,
  type OtpType,
} from './types';

/** QR codes top out around 4 KB; anything longer is not a legitimate key URI. */
export const MAX_URI_LENGTH = 4096;
/** Upper bound for issuer / account display strings after decoding. */
export const MAX_LABEL_LENGTH = 256;

export type OtpauthErrorCode =
  | 'URI_TOO_LONG'
  | 'INVALID_SCHEME'
  | 'UNSUPPORTED_TYPE'
  | 'MALFORMED_ENCODING'
  | 'MISSING_LABEL'
  | 'LABEL_TOO_LONG'
  | 'DUPLICATE_PARAMETER'
  | 'MISSING_SECRET'
  | 'INVALID_SECRET'
  | 'UNSUPPORTED_ALGORITHM'
  | 'UNSUPPORTED_DIGITS'
  | 'INVALID_PERIOD'
  | 'MISSING_COUNTER'
  | 'INVALID_COUNTER';

export type OtpauthWarningCode =
  /** Label prefix and `issuer=` disagree; the `issuer=` parameter was used. */
  | 'ISSUER_MISMATCH'
  /** Secret is shorter than the RFC 4226 minimum of 128 bits. */
  | 'WEAK_SECRET'
  /** Invisible / bidi control characters were removed from issuer or account. */
  | 'SANITIZED_LABEL';

export interface OtpauthError {
  code: OtpauthErrorCode;
  message: string;
}

export interface OtpauthWarning {
  code: OtpauthWarningCode;
  message: string;
}

export type ParseResult =
  { ok: true; account: OtpAccountParams; warnings: OtpauthWarning[] } | { ok: false; error: OtpauthError };

const SCHEME = 'otpauth://';
const DIGITS_PATTERN = /^\d{1,10}$/;

/**
 * C0/C1 controls, zero-width characters, bidi embeddings/overrides/isolates and
 * BOM. An attacker-crafted QR could otherwise render "‮moc.buhtig" as a
 * convincing "github.com" (Trojan-Source style issuer spoofing).
 */

const UNSAFE_DISPLAY_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁤⁦-⁯﻿]/g;

/** Remove invisible / bidi-control characters and trim. Shared with Manual Entry. */
export function stripUnsafeDisplayChars(value: string): string {
  return value.replace(UNSAFE_DISPLAY_CHARS, '').trim();
}

class ParseFailure extends Error {
  readonly code: OtpauthErrorCode;
  constructor(code: OtpauthErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function fail(code: OtpauthErrorCode, message: string): never {
  throw new ParseFailure(code, message);
}

function percentDecode(value: string, what: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return fail('MALFORMED_ENCODING', `The ${what} contains invalid percent-encoding.`);
  }
}

function sanitizeDisplay(value: string, what: string, warnings: OtpauthWarning[]): string {
  const cleaned = stripUnsafeDisplayChars(value);
  if (cleaned !== value.trim() && !warnings.some((w) => w.code === 'SANITIZED_LABEL')) {
    warnings.push({
      code: 'SANITIZED_LABEL',
      message: 'Hidden control characters were removed from the account label.',
    });
  }
  if (cleaned.length > MAX_LABEL_LENGTH) {
    fail('LABEL_TOO_LONG', `The ${what} is longer than ${MAX_LABEL_LENGTH} characters.`);
  }
  return cleaned;
}

function parseQuery(query: string): Map<string, string> {
  const params = new Map<string, string>();
  if (query.length === 0) return params;

  for (const pair of query.split('&')) {
    if (pair.length === 0) continue; // tolerate "a=1&&b=2" and trailing "&"
    const eq = pair.indexOf('=');
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
    const key = percentDecode(rawKey, 'parameter name').toLowerCase();

    // Ambiguity is a security bug: "secret=A&secret=B" must not be resolved
    // differently here than in whatever generated or inspected the QR code.
    if (params.has(key)) {
      fail('DUPLICATE_PARAMETER', `The "${key}" parameter appears more than once.`);
    }
    params.set(key, rawValue);
  }
  return params;
}

/**
 * Split the raw (still percent-encoded) label into issuer / account parts.
 *
 * Splitting happens *before* decoding: a literal ':' is the separator, so an
 * issuer such as "AT&T: Wireless" encoded as `AT%26T%3A%20Wireless:alice`
 * survives intact. Only when no literal ':' exists do we fall back to the
 * first `%3A`, which the Key URI spec also allows as a separator.
 */
function splitLabel(rawLabel: string): { issuerPart: string; accountPart: string } {
  let index = rawLabel.indexOf(':');
  let separatorLength = 1;
  if (index === -1) {
    index = rawLabel.toUpperCase().indexOf('%3A');
    separatorLength = 3;
  }
  if (index === -1) return { issuerPart: '', accountPart: rawLabel };
  return {
    issuerPart: rawLabel.slice(0, index),
    accountPart: rawLabel.slice(index + separatorLength),
  };
}

function parseAlgorithm(raw: string | undefined): HashAlgorithm {
  if (raw === undefined) return DEFAULT_ALGORITHM;
  // Accept "sha256" and "SHA-256" spellings seen in the wild.
  const normalized = raw.toUpperCase().replace('-', '');
  if (!isHashAlgorithm(normalized)) {
    return fail('UNSUPPORTED_ALGORITHM', 'Algorithm must be SHA1, SHA256 or SHA512.');
  }
  return normalized;
}

function parseDigits(raw: string | undefined): OtpDigits {
  if (raw === undefined) return DEFAULT_DIGITS;
  if (raw === '6') return 6;
  if (raw === '8') return 8;
  return fail('UNSUPPORTED_DIGITS', 'Digits must be 6 or 8.');
}

function parsePeriod(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PERIOD;
  const value = DIGITS_PATTERN.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < MIN_PERIOD || value > MAX_PERIOD) {
    return fail('INVALID_PERIOD', `Period must be a whole number of seconds between ${MIN_PERIOD} and ${MAX_PERIOD}.`);
  }
  return value;
}

function parseCounter(raw: string | undefined): number {
  if (raw === undefined) {
    return fail('MISSING_COUNTER', 'HOTP URIs must include a "counter" parameter.');
  }
  const value = /^\d{1,16}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value)) {
    return fail('INVALID_COUNTER', 'Counter must be a non-negative integer.');
  }
  return value;
}

function parseSecret(raw: string | undefined, warnings: OtpauthWarning[]): string {
  if (raw === undefined || raw.length === 0) {
    return fail('MISSING_SECRET', 'The QR code does not contain a secret.');
  }
  try {
    const normalized = normalizeBase32(percentDecode(raw, 'secret'));
    if (Math.floor((normalized.length * 5) / 8) < MIN_RECOMMENDED_SECRET_BYTES) {
      warnings.push({
        code: 'WEAK_SECRET',
        message: 'This secret is shorter than the recommended 128 bits.',
      });
    }
    return normalized;
  } catch (error) {
    if (error instanceof Base32Error) {
      // Deliberately generic: never echo secret characters back.
      return fail('INVALID_SECRET', `The secret is not valid Base32 (${error.code}).`);
    }
    throw error;
  }
}

function parseUnsafe(input: string): { account: OtpAccountParams; warnings: OtpauthWarning[] } {
  const warnings: OtpauthWarning[] = [];
  const uri = input.trim();

  if (uri.length > MAX_URI_LENGTH) {
    fail('URI_TOO_LONG', 'The QR code payload is too long to be a valid OTP URI.');
  }
  if (uri.slice(0, SCHEME.length).toLowerCase() !== SCHEME) {
    fail('INVALID_SCHEME', 'Not an otpauth:// URI.');
  }

  // Drop any fragment; it carries no meaning in the key URI format.
  const hashIndex = uri.indexOf('#');
  const rest = uri.slice(SCHEME.length, hashIndex === -1 ? undefined : hashIndex);

  const queryIndex = rest.indexOf('?');
  const path = queryIndex === -1 ? rest : rest.slice(0, queryIndex);
  const query = queryIndex === -1 ? '' : rest.slice(queryIndex + 1);

  const slashIndex = path.indexOf('/');
  const rawType = (slashIndex === -1 ? path : path.slice(0, slashIndex)).toLowerCase();
  const rawLabel = slashIndex === -1 ? '' : path.slice(slashIndex + 1);

  if (rawType !== 'totp' && rawType !== 'hotp') {
    fail('UNSUPPORTED_TYPE', 'Only TOTP and HOTP accounts are supported.');
  }
  const type: OtpType = rawType;

  const params = parseQuery(query);

  // --- Label: "Issuer:Account", "Issuer: Account", "Issuer%3AAccount" or just "Account".
  const { issuerPart, accountPart } = splitLabel(rawLabel);
  const labelIssuer = sanitizeDisplay(percentDecode(issuerPart, 'issuer'), 'issuer', warnings);
  const accountName = sanitizeDisplay(percentDecode(accountPart, 'account name'), 'account name', warnings);

  // --- Issuer parameter. Form-style '+' for space is common in issuer values.
  const issuerParamRaw = params.get('issuer');
  const paramIssuer =
    issuerParamRaw === undefined
      ? ''
      : sanitizeDisplay(percentDecode(issuerParamRaw.replace(/\+/g, ' '), 'issuer'), 'issuer', warnings);

  // Key URI spec: if both are present they SHOULD match. When they don't, the
  // explicit `issuer=` parameter is authoritative (it is the newer, unambiguous
  // field) and the user is warned so they can double-check the account.
  if (labelIssuer !== '' && paramIssuer !== '' && labelIssuer.toLowerCase() !== paramIssuer.toLowerCase()) {
    warnings.push({
      code: 'ISSUER_MISMATCH',
      message: `Label says "${labelIssuer}" but issuer parameter says "${paramIssuer}". Using "${paramIssuer}".`,
    });
  }
  const issuer = paramIssuer !== '' ? paramIssuer : labelIssuer;

  if (issuer === '' && accountName === '') {
    fail('MISSING_LABEL', 'The QR code has neither an issuer nor an account name.');
  }

  const secret = parseSecret(params.get('secret'), warnings);
  const algorithm = parseAlgorithm(params.get('algorithm'));
  const digits = parseDigits(params.get('digits'));

  const account: OtpAccountParams =
    type === 'totp'
      ? {
          type,
          issuer,
          accountName,
          secret,
          algorithm,
          digits,
          period: parsePeriod(params.get('period')),
        }
      : {
          type,
          issuer,
          accountName,
          secret,
          algorithm,
          digits,
          counter: parseCounter(params.get('counter')),
        };

  return { account, warnings };
}

/** Parse an `otpauth://` URI. Never throws on malformed input. */
export function parseOtpauthUri(input: string): ParseResult {
  try {
    const { account, warnings } = parseUnsafe(input);
    return { ok: true, account, warnings };
  } catch (error) {
    if (error instanceof ParseFailure) {
      return { ok: false, error: { code: error.code, message: error.message } };
    }
    throw error;
  }
}

/**
 * Serialize account params back to a canonical `otpauth://` URI (used for
 * "show QR to transfer" and for round-trip tests). Always emits the issuer in
 * both the label and the parameter, as the spec recommends.
 */
export function buildOtpauthUri(account: OtpAccountParams): string {
  const enc = encodeURIComponent;
  // Literal ':' is always the separator; colons inside either part are
  // percent-encoded by encodeURIComponent. With no issuer, an account that
  // contains ':' gets a leading separator so it isn't mistaken for "issuer:acct".
  const label =
    account.issuer !== '' || account.accountName.includes(':')
      ? `${enc(account.issuer)}:${enc(account.accountName)}`
      : enc(account.accountName);

  const params: string[] = [`secret=${account.secret}`];
  if (account.issuer !== '') params.push(`issuer=${enc(account.issuer)}`);
  params.push(`algorithm=${account.algorithm}`, `digits=${account.digits}`);
  params.push(account.type === 'totp' ? `period=${account.period}` : `counter=${account.counter}`);

  return `${SCHEME}${account.type}/${label}?${params.join('&')}`;
}
