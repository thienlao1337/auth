import * as LocalAuthentication from 'expo-local-authentication';

import { mapDeviceAuthError, type GateResult } from '../biometricGate';

/** Show the OS biometric prompt (passcode fallback enabled). */
export async function authenticateWithDevice(promptMessage: string): Promise<GateResult> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  if (level === LocalAuthentication.SecurityLevel.NONE) {
    return { ok: false, reason: 'no-device-security' };
  }
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Cancel',
    disableDeviceFallback: false,
    biometricsSecurityLevel: 'strong',
  });
  return result.success ? { ok: true } : { ok: false, reason: mapDeviceAuthError(result.error) };
}
