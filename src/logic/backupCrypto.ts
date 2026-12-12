import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

export const BACKUP_MAGIC = new Uint8Array([0x41, 0x56, 0x42, 0x4b, 0x31, 0x0a]); // "AVBK1\n"
export const DEFAULT_CHUNK_SIZE = 512 * 1024; // 512 KB per chunk
export const DEFAULT_PBKDF2_ITERATIONS = 50_000;
export const MIN_PASSPHRASE_LENGTH = 8;

export type BackupCryptoErrorCode =
  | 'WRONG_PASSPHRASE_OR_CORRUPTED'
  | 'UNSUPPORTED_FORMAT'
  | 'WEAK_PASSPHRASE';

export class BackupCryptoError extends Error {
  constructor(
    public readonly code: BackupCryptoErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'BackupCryptoError';
  }
}

export interface EncryptedBackupHeader {
  formatVersion: number;
  cipher: 'xchacha20-poly1305';
  kdf: 'pbkdf2-sha256';
  iterations: number;
  salt: string;
  baseNonce: string;
  chunkSize: number;
  totalChunks: number;
  plainSize: number;
}

export type PassphraseStrength = 'tooShort' | 'weak' | 'fair' | 'strong';

export function evaluatePassphraseStrength(passphrase: string): {
  validLength: boolean;
  strength: PassphraseStrength;
} {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    return { validLength: false, strength: 'tooShort' };
  }
  let score = 0;
  if (passphrase.length >= 12) score += 1;
  if (/[a-z]/.test(passphrase) && /[A-Z]/.test(passphrase)) score += 1;
  if (/\d/.test(passphrase)) score += 1;
  if (/[^a-zA-Z0-9]/.test(passphrase)) score += 1;

  if (score >= 3) return { validLength: true, strength: 'strong' };
  if (score >= 2) return { validLength: true, strength: 'fair' };
  return { validLength: true, strength: 'weak' };
}

function getSecureRandomBytes(length: number): Uint8Array {
  try {
    const expoCrypto = require('expo-crypto');
    if (expoCrypto && typeof expoCrypto.getRandomBytes === 'function') {
      return new Uint8Array(expoCrypto.getRandomBytes(length));
    }
  } catch {}

  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(length);
    globalThis.crypto.getRandomValues(arr);
    return arr;
  }

  throw new BackupCryptoError(
    'UNSUPPORTED_FORMAT',
    'Secure random number generator is unavailable on this device.'
  );
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function writeUint32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

/**
 * Derives a unique 24-byte nonce for chunk `chunkIndex` by XORing the last 4 bytes of `baseNonce`.
 */
function deriveChunkNonce(baseNonce: Uint8Array, chunkIndex: number): Uint8Array {
  const nonce = new Uint8Array(baseNonce);
  nonce[20] ^= (chunkIndex >>> 24) & 0xff;
  nonce[21] ^= (chunkIndex >>> 16) & 0xff;
  nonce[22] ^= (chunkIndex >>> 8) & 0xff;
  nonce[23] ^= chunkIndex & 0xff;
  return nonce;
}

/**
 * Binds each chunk to the unencrypted header, its chunk index, and whether it is the final chunk.
 */
function buildChunkAad(headerBytes: Uint8Array, chunkIndex: number, isLast: boolean): Uint8Array {
  const aad = new Uint8Array(headerBytes.length + 5);
  aad.set(headerBytes, 0);
  writeUint32BE(aad, headerBytes.length, chunkIndex);
  aad[headerBytes.length + 4] = isLast ? 1 : 0;
  return aad;
}

/**
 * Checks whether raw file bytes begin with the AssetVault encrypted backup magic (`AVBK1\n`).
 */
export function isEncryptedBackupBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < BACKUP_MAGIC.length) return false;
  for (let i = 0; i < BACKUP_MAGIC.length; i++) {
    if (bytes[i] !== BACKUP_MAGIC[i]) return false;
  }
  return true;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Encrypts raw backup bytes using PBKDF2-HMAC-SHA256 + chunked XChaCha20-Poly1305.
 */
export async function encryptBackupBytes(
  plainBytes: Uint8Array,
  passphrase: string,
  onProgress?: (currentChunk: number, totalChunks: number) => void,
  options?: { iterations?: number; chunkSize?: number }
): Promise<Uint8Array> {
  if (!passphrase || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new BackupCryptoError(
      'WEAK_PASSPHRASE',
      `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`
    );
  }

  const iterations = options?.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const chunkSize = options?.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const salt = getSecureRandomBytes(16);
  const baseNonce = getSecureRandomBytes(24);

  const key = await pbkdf2Async(sha256, utf8ToBytes(passphrase), salt, {
    c: iterations,
    dkLen: 32,
    asyncTick: 100,
  });

  const totalChunks = Math.max(1, Math.ceil(plainBytes.length / chunkSize));
  const header: EncryptedBackupHeader = {
    formatVersion: 1,
    cipher: 'xchacha20-poly1305',
    kdf: 'pbkdf2-sha256',
    iterations,
    salt: toBase64(salt),
    baseNonce: toBase64(baseNonce),
    chunkSize,
    totalChunks,
    plainSize: plainBytes.length,
  };

  const headerBytes = utf8ToBytes(JSON.stringify(header));
  const encryptedChunks: Uint8Array[] = [];
  let payloadTotalLen = 0;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, plainBytes.length);
    const slice = plainBytes.subarray(start, end);
    const nonce = deriveChunkNonce(baseNonce, i);
    const aad = buildChunkAad(headerBytes, i, i === totalChunks - 1);
    const cipherChunk = xchacha20poly1305(key, nonce, aad).encrypt(slice);

    encryptedChunks.push(cipherChunk);
    payloadTotalLen += 4 + cipherChunk.length;

    onProgress?.(i + 1, totalChunks);
    if (i < totalChunks - 1) {
      await yieldToEventLoop();
    }
  }

  const totalOutLen = BACKUP_MAGIC.length + 4 + headerBytes.length + payloadTotalLen;
  const out = new Uint8Array(totalOutLen);
  let offset = 0;

  out.set(BACKUP_MAGIC, offset);
  offset += BACKUP_MAGIC.length;

  writeUint32BE(out, offset, headerBytes.length);
  offset += 4;

  out.set(headerBytes, offset);
  offset += headerBytes.length;

  for (const chunk of encryptedChunks) {
    writeUint32BE(out, offset, chunk.length);
    offset += 4;
    out.set(chunk, offset);
    offset += chunk.length;
  }

  return out;
}

/**
 * Decrypts an `.avbackup` byte buffer. Always throws generic `WRONG_PASSPHRASE_OR_CORRUPTED`
 * on wrong passphrase, tampering, or truncation.
 */
export async function decryptBackupBytes(
  encryptedBytes: Uint8Array,
  passphrase: string,
  onProgress?: (currentChunk: number, totalChunks: number) => void
): Promise<Uint8Array> {
  if (!isEncryptedBackupBytes(encryptedBytes) || encryptedBytes.length < BACKUP_MAGIC.length + 4) {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  let offset = BACKUP_MAGIC.length;
  const headerLen = readUint32BE(encryptedBytes, offset);
  offset += 4;

  if (headerLen <= 0 || headerLen > 65536 || offset + headerLen > encryptedBytes.length) {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  const headerBytes = encryptedBytes.subarray(offset, offset + headerLen);
  offset += headerLen;

  let header: EncryptedBackupHeader;
  try {
    const headerStr = new TextDecoder().decode(headerBytes);
    header = JSON.parse(headerStr);
  } catch {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  if (header.formatVersion !== 1) {
    throw new BackupCryptoError(
      'UNSUPPORTED_FORMAT',
      'Update the app to import this backup.'
    );
  }

  if (
    header.cipher !== 'xchacha20-poly1305' ||
    header.kdf !== 'pbkdf2-sha256' ||
    typeof header.iterations !== 'number' ||
    header.iterations < 1000 ||
    typeof header.totalChunks !== 'number' ||
    header.totalChunks < 1 ||
    typeof header.plainSize !== 'number' ||
    header.plainSize < 0
  ) {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  let salt: Uint8Array;
  let baseNonce: Uint8Array;
  try {
    salt = fromBase64(header.salt);
    baseNonce = fromBase64(header.baseNonce);
    if (salt.length !== 16 || baseNonce.length !== 24) {
      throw new Error('Invalid header key parameters');
    }
  } catch {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  const key = await pbkdf2Async(sha256, utf8ToBytes(passphrase), salt, {
    c: header.iterations,
    dkLen: 32,
    asyncTick: 100,
  });

  const out = new Uint8Array(header.plainSize);
  let outOffset = 0;

  for (let i = 0; i < header.totalChunks; i++) {
    if (offset + 4 > encryptedBytes.length) {
      throw new BackupCryptoError(
        'WRONG_PASSPHRASE_OR_CORRUPTED',
        'Wrong passphrase or file is corrupted.'
      );
    }

    const chunkLen = readUint32BE(encryptedBytes, offset);
    offset += 4;

    if (chunkLen < 16 || offset + chunkLen > encryptedBytes.length) {
      throw new BackupCryptoError(
        'WRONG_PASSPHRASE_OR_CORRUPTED',
        'Wrong passphrase or file is corrupted.'
      );
    }

    const cipherSlice = encryptedBytes.subarray(offset, offset + chunkLen);
    offset += chunkLen;

    const nonce = deriveChunkNonce(baseNonce, i);
    const aad = buildChunkAad(headerBytes, i, i === header.totalChunks - 1);

    let plainSlice: Uint8Array;
    try {
      plainSlice = xchacha20poly1305(key, nonce, aad).decrypt(cipherSlice);
    } catch {
      throw new BackupCryptoError(
        'WRONG_PASSPHRASE_OR_CORRUPTED',
        'Wrong passphrase or file is corrupted.'
      );
    }

    if (outOffset + plainSlice.length > out.length) {
      throw new BackupCryptoError(
        'WRONG_PASSPHRASE_OR_CORRUPTED',
        'Wrong passphrase or file is corrupted.'
      );
    }

    out.set(plainSlice, outOffset);
    outOffset += plainSlice.length;

    onProgress?.(i + 1, header.totalChunks);
    if (i < header.totalChunks - 1) {
      await yieldToEventLoop();
    }
  }

  // Catch trailing extra bytes or truncated plain output
  if (offset !== encryptedBytes.length || outOffset !== header.plainSize) {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  return out;
}

/**
 * Simple in-memory rate limiter for repeated wrong-passphrase attempts.
 */
export class PassphraseRateLimiter {
  private failures = 0;
  private blockedUntilMs = 0;

  getRemainingCooldownSeconds(nowMs: number = Date.now()): number {
    if (nowMs >= this.blockedUntilMs) return 0;
    return Math.ceil((this.blockedUntilMs - nowMs) / 1000);
  }

  recordFailure(nowMs: number = Date.now()): number {
    this.failures += 1;
    if (this.failures >= 5) {
      const exponent = Math.min(this.failures - 5, 3); // 15s, 30s, 60s, 120s
      const cooldownMs = 15_000 * Math.pow(2, exponent);
      this.blockedUntilMs = nowMs + cooldownMs;
    }
    return this.getRemainingCooldownSeconds(nowMs);
  }

  reset(): void {
    this.failures = 0;
    this.blockedUntilMs = 0;
  }
}
