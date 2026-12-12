/**
 * Public surface of the crypto core. Feature and UI layers import from here,
 * never from individual files, so internals can change without ripple effects.
 */
export * from './types';
export { Base32Error, OtpError, type Base32ErrorCode, type OtpErrorCode } from './errors';
export {
  decodeBase32,
  encodeBase32,
  normalizeBase32,
  validateBase32Secret,
  MIN_RECOMMENDED_SECRET_BYTES,
  type SecretValidation,
} from './base32';
export { generateHotp, dynamicTruncate, encodeCounter, type HotpOptions } from './hotp';
export { generateTotp, getTotpCounter, getTotpWindow, type TotpOptions, type TotpWindow } from './totp';
export { generateCode, formatCode } from './otp';
export {
  parseOtpauthUri,
  buildOtpauthUri,
  MAX_URI_LENGTH,
  MAX_LABEL_LENGTH,
  type ParseResult,
  type OtpauthError,
  type OtpauthErrorCode,
  type OtpauthWarning,
  type OtpauthWarningCode,
} from './otpauthParser';
