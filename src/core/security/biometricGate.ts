/**
 * Unlock gate outcomes (ADR-4 option A: app-enforced biometric gate with
 * device-passcode fallback).
 *
 * Policy decisions:
 *   - A device with NO screen lock is refused outright (`no-device-security`).
 *     Without a passcode the Keychain "WhenUnlocked" class is always open and
 *     anyone holding the phone holds the vault, so the gate would be theatre.
 *   - Cancels are not errors: the lock screen just offers "Unlock" again.
 *   - Android biometrics are restricted to Class 3 ("strong"): Class 2 face
 *     unlock is camera-based and can be fooled by a photo. Weak-only devices
 *     fall back to the device PIN/pattern/password instead.
 */
export type GateFailureReason = 'cancelled' | 'lockout' | 'no-device-security' | 'unavailable' | 'failed';

export type GateResult = { ok: true } | { ok: false; reason: GateFailureReason };

/** Mirror of expo-local-authentication's `LocalAuthenticationError` (kept local so this file stays pure). */
export type DeviceAuthError =
  | 'not_enrolled'
  | 'user_cancel'
  | 'app_cancel'
  | 'not_available'
  | 'lockout'
  | 'no_space'
  | 'timeout'
  | 'unable_to_process'
  | 'unknown'
  | 'system_cancel'
  | 'user_fallback'
  | 'invalid_context'
  | 'passcode_not_set'
  | 'authentication_failed';

export function mapDeviceAuthError(error: DeviceAuthError): GateFailureReason {
  switch (error) {
    case 'user_cancel':
    case 'app_cancel':
    case 'system_cancel':
    case 'user_fallback':
      return 'cancelled';
    case 'lockout':
      return 'lockout';
    case 'passcode_not_set':
    case 'not_enrolled':
      return 'no-device-security';
    case 'not_available':
      return 'unavailable';
    case 'authentication_failed':
    case 'timeout':
    case 'unable_to_process':
    case 'no_space':
    case 'invalid_context':
    case 'unknown':
      return 'failed';
  }
}

export const GATE_MESSAGES: Readonly<Record<GateFailureReason, string | null>> = {
  cancelled: null,
  lockout: 'Too many failed attempts. Unlock your device with its passcode, then try again.',
  'no-device-security':
    'SentinelOTP needs a device passcode. Set a screen lock in system settings to protect your codes.',
  unavailable: 'Device authentication is unavailable right now.',
  failed: 'Authentication failed. Please try again.',
};
