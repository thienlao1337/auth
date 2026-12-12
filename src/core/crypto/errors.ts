/**
 * Typed errors for the crypto core.
 *
 * Error messages intentionally never echo secret material (not even a single
 * offending character of a Base32 secret) because error strings tend to end up
 * in logs, crash reports and toasts. Positions are reported instead.
 */

export type Base32ErrorCode = 'EMPTY' | 'INVALID_CHARACTER' | 'INVALID_LENGTH' | 'INVALID_PADDING';

export class Base32Error extends Error {
  readonly code: Base32ErrorCode;
  /** Zero-based index into the *original* input string, when applicable. */
  readonly position: number | undefined;

  constructor(code: Base32ErrorCode, message: string, position?: number) {
    super(message);
    this.name = 'Base32Error';
    this.code = code;
    this.position = position;
  }
}

export type OtpErrorCode =
  'EMPTY_SECRET' | 'INVALID_COUNTER' | 'INVALID_DIGITS' | 'INVALID_ALGORITHM' | 'INVALID_PERIOD' | 'INVALID_TIMESTAMP';

export class OtpError extends Error {
  readonly code: OtpErrorCode;

  constructor(code: OtpErrorCode, message: string) {
    super(message);
    this.name = 'OtpError';
    this.code = code;
  }
}
