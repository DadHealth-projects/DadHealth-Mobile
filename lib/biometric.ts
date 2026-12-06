import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

import { supabase } from './supabase';

const LEGACY_CREDENTIALS_KEY = 'dadhealth.biometric.credentials';
const LEGACY_SESSION_KEY = 'dadhealth.biometric.session.v2';
const DEVICE_ID_KEY = 'dadhealth.biometric.device.v3.id';
const CREDENTIAL_KEY = 'dadhealth.biometric.device.v4.credential';
const ENABLED_KEY = 'dadhealth.biometric.device.v3.enabled';
const OWNER_KEY = 'dadhealth.biometric.device.owner';
let credentialWork: Promise<unknown> = Promise.resolve();
function withCredentialLock<T>(work: () => Promise<T>): Promise<T> {
  const next = credentialWork.then(work, work);
  credentialWork = next.catch(() => undefined);
  return next;
}

const CONFIGURED_WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? 'https://www.dadhealth.co.uk';
const WEB_URL = CONFIGURED_WEB_URL
  .replace(/^https:\/\/dadhealth\.co\.uk(?=\/|$)/, 'https://www.dadhealth.co.uk')
  .replace(/\/$/, '');

export type BiometricResult = { success: boolean; error?: string; code?: string };

const secureStoreOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

async function removeLegacyCredentials(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(LEGACY_CREDENTIALS_KEY, secureStoreOptions),
    SecureStore.deleteItemAsync(LEGACY_SESSION_KEY, secureStoreOptions),
  ]);
}

async function clearCurrentDeviceCredential(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(ENABLED_KEY, secureStoreOptions),
    SecureStore.deleteItemAsync(DEVICE_ID_KEY, secureStoreOptions),
    SecureStore.deleteItemAsync(CREDENTIAL_KEY, secureStoreOptions),
    SecureStore.deleteItemAsync(OWNER_KEY, secureStoreOptions),
  ]);
}

async function readDeviceId(): Promise<string | null> {
  return SecureStore.getItemAsync(DEVICE_ID_KEY, secureStoreOptions);
}

function mapLocalAuthenticationFailure(
  result: LocalAuthentication.LocalAuthenticationResult,
): BiometricResult {
  if (result.success) return { success: true };

  const code = result.error as string | null;
  const error = code === 'user_cancel' || code === 'system_cancel' || code === 'app_cancel' || code === 'user_fallback'
    ? 'Authentication cancelled.'
    : code === 'lockout'
      ? 'Too many attempts. Please sign in with your password.'
      : 'Biometric sign-in could not confirm your identity. Please try again.';
  return { success: false, error, code: code ?? undefined };
}

function mapExchangeError(status: number, code?: string): BiometricResult {
  if (status === 429 || code === 'rate_limited') {
    return {
      success: false,
      error: 'Too many biometric sign-in attempts. Wait 15 minutes and try again.',
      code: 'rate_limited',
    };
  }
  if (status === 401 || code === 'credential_invalid') {
    return {
      success: false,
      error: 'Biometric login is no longer active on this device. Sign in with your password to enable it again.',
      code: 'credential_invalid',
    };
  }
  return {
    success: false,
    error: 'Biometric sign-in is temporarily unavailable. Check your connection and try again.',
    code: code ?? 'exchange_unavailable',
  };
}

async function revokeServerDevice(accessToken: string, deviceId: string): Promise<Response> {
  return fetch(`${WEB_URL}/api/auth/biometric/device`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ deviceId }),
  });
}

export async function isBiometricAvailable(): Promise<boolean> {
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  if (!hasHardware) return false;
  return LocalAuthentication.isEnrolledAsync();
}

export async function getBiometricLabel(): Promise<string> {
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
  if (Platform.OS !== 'ios') return 'Biometrics';
  if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'Face ID';
  if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'Touch ID';
  return 'Biometrics';
}

export async function hasBiometricCredentials(expectedOwner?: string): Promise<boolean> {
  try {
    await removeLegacyCredentials();
    const [enabled, deviceId, credential, owner] = await Promise.all([
      SecureStore.getItemAsync(ENABLED_KEY, secureStoreOptions),
      readDeviceId(),
      SecureStore.getItemAsync(CREDENTIAL_KEY, secureStoreOptions),
      SecureStore.getItemAsync(OWNER_KEY, secureStoreOptions),
    ]);
    return enabled === 'true' &&
      Boolean(deviceId) &&
      Boolean(credential) &&
      Boolean(owner) &&
      (!expectedOwner || owner === expectedOwner);
  } catch {
    return false;
  }
}

export async function enrollBiometricCredential(accessToken: string): Promise<BiometricResult> {
  return withCredentialLock(() => enrollCredential(accessToken));
}
async function enrollCredential(accessToken: string): Promise<BiometricResult> {
  const identity = await supabase.auth.getUser(accessToken);
  if (identity.error || !identity.data.user) return { success: false, code: 'auth_required', error: 'Please sign in again.' };
  const owner = identity.data.user.id;
  if (!(await isBiometricAvailable())) {
    return { success: false, error: 'Biometric login is not set up on this device.' };
  }

  const authentication = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Enable biometric sign-in',
    cancelLabel: 'Cancel',
    disableDeviceFallback: true,
    biometricsSecurityLevel: 'strong',
  });

  const authenticationResult = mapLocalAuthenticationFailure(authentication);
  if (!authenticationResult.success) return authenticationResult;

  const credential = bytesToHex(await Crypto.getRandomBytesAsync(32));
  const previousDeviceId = await readDeviceId().catch(() => null);
  const previousOwner = await SecureStore.getItemAsync(
    OWNER_KEY,
    secureStoreOptions,
  );
  let deviceId: string | null = null;
  let response: Response;

  try {
    response = await fetch(`${WEB_URL}/api/auth/biometric/device`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ credential }),
    });
  } catch {
    return {
      success: false,
      error: 'Dad Health could not reach secure sign-in to enable biometric sign-in. Check your connection and try again.',
      code: 'network_unavailable',
    };
  }

  const body = await response.json().catch(() => ({})) as { deviceId?: string; code?: string };

  if (!response.ok || typeof body.deviceId !== 'string') {
    if (response.status === 401) {
      return {
        success: false,
        error: 'Your sign-in session ended before biometric sign-in could be enabled. Sign in again and retry.',
        code: body.code ?? 'auth_required',
      };
    }
    return {
      success: false,
      error: 'Biometric sign-in could not be enabled because secure sign-in did not accept the request. Please try again.',
      code: body.code ?? 'enrollment_unavailable',
    };
  }

  deviceId = body.deviceId;
  try {
    const current = await supabase.auth.getSession();
    if (current.data.session?.user.id !== owner) {
      await revokeServerDevice(accessToken, deviceId);
      return { success: false, code: 'account_changed', error: 'Your account changed.' };
    }
    await SecureStore.deleteItemAsync(ENABLED_KEY, secureStoreOptions);
    await SecureStore.setItemAsync(OWNER_KEY, owner, secureStoreOptions);
    await SecureStore.setItemAsync(CREDENTIAL_KEY, credential, secureStoreOptions);
    await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId, secureStoreOptions);
    await SecureStore.setItemAsync(ENABLED_KEY, 'true', secureStoreOptions);
    await removeLegacyCredentials();
  } catch {
    await clearCurrentDeviceCredential().catch(() => {});
    if (deviceId) await revokeServerDevice(accessToken, deviceId).catch(() => null);
    return {
      success: false,
      error: 'Biometric sign-in could not be saved securely on this device. Please try enabling it again.',
      code: 'secure_storage_failed',
    };
  }

  if (
    previousOwner === owner &&
    previousDeviceId &&
    previousDeviceId !== deviceId
  ) {
    await revokeServerDevice(accessToken, previousDeviceId).catch(() => null);
  }

  return { success: true };
}

export async function clearBiometricCredentials(): Promise<void> {
  await withCredentialLock(async () => {
    await clearCurrentDeviceCredential();
    await removeLegacyCredentials();
  });
}

export async function clearOwnerBiometricCredentials(owner: string): Promise<void> {
  await withCredentialLock(async () => {
    const storedOwner = await SecureStore.getItemAsync(OWNER_KEY, secureStoreOptions);
    if (storedOwner !== owner) {
      // Pre-owner credentials can only be attributed while this owner still
      // has the active session; never erase a different account's enrollment.
      const current = await supabase.auth.getSession();
      if (storedOwner || current.data.session?.user.id !== owner) return;
    }
    await clearCurrentDeviceCredential();
    await removeLegacyCredentials();
  });
}

export async function disableBiometricLogin(accessToken: string): Promise<BiometricResult> {
  return withCredentialLock(() => disableCredential(accessToken));
}

async function disableCredential(accessToken: string): Promise<BiometricResult> {
  try {
    const identity = await supabase.auth.getUser(accessToken);

    if (identity.error || !identity.data.user) {
      return { success: false, error: 'Please sign in again.' };
    }

    const owner = await SecureStore.getItemAsync(OWNER_KEY, secureStoreOptions);

    if (owner && owner !== identity.data.user.id) {
      return {
        success: false,
        error: 'This biometric credential belongs to another account.',
      };
    }
    const deviceId = await readDeviceId();
    if (deviceId) {
      let response: Response;
      try {
        response = await revokeServerDevice(accessToken, deviceId);
      } catch {
        return {
          success: false,
          error: 'Biometric login could not be turned off. Check your connection and try again.',
        };
      }
      if (!response.ok) {
        return {
          success: false,
          error: response.status === 401
            ? 'Your session ended before biometric login could be turned off. Sign in again and retry.'
            : 'Biometric login could not be turned off right now. Please try again.',
        };
      }
    }

    try {
      await clearCurrentDeviceCredential();
      await removeLegacyCredentials();
    } catch {
      return {
        success: false,
        error: 'Biometric login was revoked, but its saved device credential could not be removed. Please try again.',
      };
    }
    return { success: true };
  } catch {
    return {
      success: false,
      error: 'Biometric login could not be turned off right now. Please try again.',
    };
  }
}

async function performBiometricLogin(): Promise<BiometricResult> {
  if (!(await isBiometricAvailable())) {
    return { success: false, error: 'Biometric login is not set up on this device.' };
  }

  const [deviceId, owner, enabled] = await Promise.all([
    readDeviceId(),
    SecureStore.getItemAsync(OWNER_KEY, secureStoreOptions),
    SecureStore.getItemAsync(ENABLED_KEY, secureStoreOptions),
  ]);

  const current = await supabase.auth.getSession();

  if (current.data.session) {
    return {
      success: false,
      error: 'Sign out before using biometric sign-in.',
      code: 'session_active',
    };
  }

  if (!deviceId || !owner || enabled !== 'true') {
    return { success: false, error: 'Sign in with your password once to enable biometric login.' };
  }

  const authentication = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Log in to Dad Health',
    fallbackLabel: 'Use password',
    cancelLabel: 'Cancel',
    disableDeviceFallback: true,
    biometricsSecurityLevel: 'strong',
  });
  const authenticationResult = mapLocalAuthenticationFailure(authentication);
  if (!authenticationResult.success) return authenticationResult;

  let credential: string | null;
  try {
    credential = await SecureStore.getItemAsync(CREDENTIAL_KEY, secureStoreOptions);
  } catch {
    return {
      success: false,
      error: 'Dad Health could not read the saved biometric sign-in from secure storage. Sign in with your password to enable it again.',
      code: 'credential_unavailable',
    };
  }

  if (!credential) {
    await clearCurrentDeviceCredential().catch(() => {});
    return {
      success: false,
      error: 'Biometric login needs to be enabled again. Sign in with your password to continue.',
      code: 'credential_unavailable',
    };
  }

  let response: Response;
  try {
    response = await fetch(`${WEB_URL}/api/auth/biometric/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, credential }),
    });
  } catch {
    return mapExchangeError(0, 'network_unavailable');
  }

  const body = await response.json().catch(() => ({})) as { tokenHash?: string; code?: string };
  if (!response.ok || typeof body.tokenHash !== 'string') {
    const result = mapExchangeError(response.status, body.code);
    if (result.code === 'credential_invalid') {
      await clearCurrentDeviceCredential().catch(() => {});
    }
    return result;
  }

  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: body.tokenHash,
    type: 'magiclink',
  });
  if (error || !data.session) {
    return {
      success: false,
      error: 'The secure biometric sign-in code expired. Try biometric sign-in again.',
      code: 'token_exchange_failed',
    };
  }

  if (data.session.user.id !== owner) {
    const result = await supabase.auth.signOut({ scope: 'local' });

    await clearCurrentDeviceCredential();

    return {
      success: false,
      error: result.error
        ? 'Secure sign-in could not be completed. Restart the app and sign in again.'
        : 'Biometric account verification failed. Sign in with your password.',
      code: 'account_mismatch',
    };
  }

  return { success: true };
}

export async function biometricLogin(): Promise<BiometricResult> {
  try {
    return await withCredentialLock(performBiometricLogin);
  } catch {
    return {
      success: false,
      error: 'Biometric sign-in could not be completed on this device. Please try again or use your password.',
      code: 'biometric_unavailable',
    };
  }
}
