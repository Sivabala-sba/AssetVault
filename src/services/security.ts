import { Platform } from 'react-native';
import { encryptTextAtRest, decryptTextAtRest } from '../logic/privacy';

const KEY_MASTER = 'assetvault_master_key_v1';
const KEY_PIN_HASH = 'assetvault_pin_hash_v1';
const KEY_PIN_SALT = 'assetvault_pin_salt_v1';
const KEY_LOCK_CONFIG = 'assetvault_lock_config_v1';

export type LockTimeoutSeconds = 0 | 60 | 300; // Immediate, 1 min, 5 min

export interface AppLockConfig {
  enabled: boolean;
  biometricEnabled: boolean;
  timeoutSeconds: LockTimeoutSeconds;
}

export const DEFAULT_LOCK_CONFIG: AppLockConfig = {
  enabled: false,
  biometricEnabled: true,
  timeoutSeconds: 0,
};

// In-memory fallback for Jest / environments without native SecureStore
const memorySecureStore = new Map<string, string>();

function getSecureStore(): any {
  try {
    const mod = require('expo-secure-store');
    if (mod && mod.getItemAsync && mod.setItemAsync) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

function getLocalAuth(): any {
  try {
    return require('expo-local-authentication');
  } catch {
    return null;
  }
}

function getExpoCrypto(): any {
  try {
    return require('expo-crypto');
  } catch {
    return null;
  }
}

async function secureGet(key: string): Promise<string | null> {
  const store = getSecureStore();
  if (store) {
    try {
      const val = await store.getItemAsync(key);
      if (val !== null && val !== undefined) {
        return val;
      }
    } catch {
      // fallback
    }
  }
  return memorySecureStore.get(key) ?? null;
}

async function secureSet(key: string, value: string): Promise<void> {
  memorySecureStore.set(key, value);
  const store = getSecureStore();
  if (store) {
    try {
      await store.setItemAsync(key, value);
    } catch {
      // fallback already set
    }
  }
}

export async function secureDelete(key: string): Promise<void> {
  memorySecureStore.delete(key);
  const store = getSecureStore();
  if (store) {
    try {
      await store.deleteItemAsync(key);
    } catch {
      // ignore
    }
  }
}

export async function getAppPreference(key: string): Promise<string | null> {
  return secureGet(`pref_${key}`);
}

export async function setAppPreference(key: string, value: string): Promise<void> {
  await secureSet(`pref_${key}`, value);
}

export function generateRandomHex(byteCount: number = 16): string {
  const cryptoMod = getExpoCrypto();
  if (cryptoMod && cryptoMod.getRandomBytes) {
    try {
      const bytes: Uint8Array = cryptoMod.getRandomBytes(byteCount);
      if (bytes && bytes.length === byteCount) {
        return Array.from(bytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      }
    } catch {
      // fallback
    }
  }

  let hex = '';
  for (let i = 0; i < byteCount; i++) {
    hex += Math.floor(Math.random() * 256)
      .toString(16)
      .padStart(2, '0');
  }
  return hex;
}

async function digestSha256(input: string): Promise<string> {
  const cryptoMod = getExpoCrypto();
  if (cryptoMod && cryptoMod.digestStringAsync && cryptoMod.CryptoDigestAlgorithm) {
    try {
      const digest = await cryptoMod.digestStringAsync(
        cryptoMod.CryptoDigestAlgorithm.SHA256,
        input
      );
      if (digest) return digest;
    } catch {
      // fallback
    }
  }

  // Deterministic JS fallback hash for tests
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

// ── Master Encryption Key (Keychain / Keystore) ──────────────────────────────

let cachedMasterKey: string | null = null;

export async function getOrCreateMasterKey(): Promise<string> {
  if (cachedMasterKey) return cachedMasterKey;

  let existing = await secureGet(KEY_MASTER);
  if (!existing) {
    existing = generateRandomHex(32); // 256-bit key
    await secureSet(KEY_MASTER, existing);
  }
  cachedMasterKey = existing;
  return existing;
}

export async function encryptFieldAtRest(value?: string | null): Promise<string | undefined> {
  if (!value) return value ?? undefined;
  const key = await getOrCreateMasterKey();
  const iv = generateRandomHex(16);
  return encryptTextAtRest(value, key, iv);
}

export async function decryptFieldAtRest(value?: string | null): Promise<string | undefined> {
  if (!value) return value ?? undefined;
  const key = await getOrCreateMasterKey();
  return decryptTextAtRest(value, key);
}

// ── PIN & Biometric Lock ─────────────────────────────────────────────────────

export async function getLockConfig(): Promise<AppLockConfig> {
  const raw = await secureGet(KEY_LOCK_CONFIG);
  if (!raw) return { ...DEFAULT_LOCK_CONFIG };
  try {
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed.enabled),
      biometricEnabled: parsed.biometricEnabled !== false,
      timeoutSeconds: ([0, 60, 300].includes(parsed.timeoutSeconds)
        ? parsed.timeoutSeconds
        : 0) as LockTimeoutSeconds,
    };
  } catch {
    return { ...DEFAULT_LOCK_CONFIG };
  }
}

export async function setLockConfig(updates: Partial<AppLockConfig>): Promise<AppLockConfig> {
  const current = await getLockConfig();
  const next: AppLockConfig = { ...current, ...updates };
  await secureSet(KEY_LOCK_CONFIG, JSON.stringify(next));
  return next;
}

export async function isPinSet(): Promise<boolean> {
  const hash = await secureGet(KEY_PIN_HASH);
  return Boolean(hash);
}

export async function setPin(pin: string): Promise<void> {
  const salt = generateRandomHex(16);
  const hash = await digestSha256(`${salt}:${pin}`);
  await secureSet(KEY_PIN_SALT, salt);
  await secureSet(KEY_PIN_HASH, hash);
  await setLockConfig({ enabled: true });
}

export async function verifyPin(pin: string): Promise<boolean> {
  const salt = await secureGet(KEY_PIN_SALT);
  const storedHash = await secureGet(KEY_PIN_HASH);
  if (!salt || !storedHash) return false;
  const candidate = await digestSha256(`${salt}:${pin}`);
  return candidate === storedHash;
}

export async function disableAppLock(): Promise<void> {
  await secureDelete(KEY_PIN_HASH);
  await secureDelete(KEY_PIN_SALT);
  await setLockConfig({ enabled: false });
}

export async function clearAllSecurityKeys(): Promise<void> {
  cachedMasterKey = null;
  await secureDelete(KEY_PIN_HASH);
  await secureDelete(KEY_PIN_SALT);
  await secureDelete(KEY_LOCK_CONFIG);
  await secureDelete(KEY_MASTER);
}

export async function isBiometricAvailable(): Promise<{
  hasHardware: boolean;
  isEnrolled: boolean;
}> {
  const auth = getLocalAuth();
  if (!auth) return { hasHardware: false, isEnrolled: false };
  try {
    const hasHardware = await auth.hasHardwareAsync();
    const isEnrolled = hasHardware ? await auth.isEnrolledAsync() : false;
    return { hasHardware, isEnrolled };
  } catch {
    return { hasHardware: false, isEnrolled: false };
  }
}

export async function authenticateWithBiometrics(
  promptMessage: string = 'Unlock AssetVault'
): Promise<boolean> {
  const auth = getLocalAuth();
  if (!auth) return false;
  try {
    const res = await auth.authenticateAsync({
      promptMessage,
      fallbackLabel: 'Use PIN',
      disableDeviceFallback: true,
    });
    return Boolean(res?.success);
  } catch {
    return false;
  }
}
