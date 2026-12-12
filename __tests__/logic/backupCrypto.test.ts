import {
  BackupCryptoError,
  decryptBackupBytes,
  encryptBackupBytes,
  evaluatePassphraseStrength,
  isEncryptedBackupBytes,
  PassphraseRateLimiter,
} from '../../src/logic/backupCrypto';

describe('Encrypted backup crypto (XChaCha20-Poly1305 + PBKDF2)', () => {
  const testPassphrase = 'Vault!2026#Secure';
  const fastOpts = { iterations: 1000, chunkSize: 64 };

  it('evaluates passphrase length and strength tiers', () => {
    expect(evaluatePassphraseStrength('short').validLength).toBe(false);
    expect(evaluatePassphraseStrength('short').strength).toBe('tooShort');
    expect(evaluatePassphraseStrength('abcdefgh').validLength).toBe(true);
    expect(evaluatePassphraseStrength('abcdefgh').strength).toBe('weak');
    expect(evaluatePassphraseStrength('Abcdefg1').strength).toBe('fair');
    expect(evaluatePassphraseStrength('Vault!2026#Secure').strength).toBe('strong');
  });

  it('rejects passphrases shorter than 8 characters', async () => {
    await expect(
      encryptBackupBytes(new Uint8Array([1, 2, 3]), '1234567', undefined, fastOpts)
    ).rejects.toThrow(BackupCryptoError);
  });

  it('round-trips multi-chunk payloads and reports progress', async () => {
    const plain = new Uint8Array(210);
    for (let i = 0; i < plain.length; i++) {
      plain[i] = (i * 31) & 0xff;
    }

    const encSteps: number[] = [];
    const decSteps: number[] = [];

    const encrypted = await encryptBackupBytes(
      plain,
      testPassphrase,
      (done) => encSteps.push(done),
      fastOpts
    );

    expect(isEncryptedBackupBytes(encrypted)).toBe(true);
    expect(encSteps).toEqual([1, 2, 3, 4]);

    const decrypted = await decryptBackupBytes(encrypted, testPassphrase, (done) =>
      decSteps.push(done)
    );
    expect(decSteps).toEqual([1, 2, 3, 4]);
    expect(decrypted).toEqual(plain);
  });

  it('fails with generic error on wrong passphrase', async () => {
    const plain = new TextEncoder().encode('AssetVault secret zip payload');
    const encrypted = await encryptBackupBytes(plain, testPassphrase, undefined, fastOpts);

    await expect(decryptBackupBytes(encrypted, 'WrongPass123')).rejects.toMatchObject({
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
      message: 'Wrong passphrase or file is corrupted.',
    });
  });

  it('detects 1-byte tampering in payload and in header', async () => {
    const plain = new TextEncoder().encode('AssetVault tamper test payload 1234567890');
    const encrypted = await encryptBackupBytes(plain, testPassphrase, undefined, fastOpts);

    // Flip 1 byte near the end (ciphertext / Poly1305 tag)
    const tamperedPayload = new Uint8Array(encrypted);
    tamperedPayload[tamperedPayload.length - 5] ^= 0x01;
    await expect(decryptBackupBytes(tamperedPayload, testPassphrase)).rejects.toMatchObject({
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
    });

    // Flip 1 byte in the unencrypted JSON header (bound via AAD)
    const tamperedHeader = new Uint8Array(encrypted);
    tamperedHeader[60] ^= 0x01;
    await expect(decryptBackupBytes(tamperedHeader, testPassphrase)).rejects.toMatchObject({
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
    });
  });

  it('detects truncated files and trailing bytes', async () => {
    const plain = new Uint8Array(150).fill(7);
    const encrypted = await encryptBackupBytes(plain, testPassphrase, undefined, fastOpts);

    const truncated = encrypted.subarray(0, encrypted.length - 10);
    await expect(decryptBackupBytes(truncated, testPassphrase)).rejects.toMatchObject({
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
    });

    const withTrailing = new Uint8Array(encrypted.length + 4);
    withTrailing.set(encrypted, 0);
    await expect(decryptBackupBytes(withTrailing, testPassphrase)).rejects.toMatchObject({
      code: 'WRONG_PASSPHRASE_OR_CORRUPTED',
    });
  });

  it('rate-limits repeated failed passphrase attempts and resets on success', () => {
    const limiter = new PassphraseRateLimiter();
    const t0 = 1_000_000;

    expect(limiter.getRemainingCooldownSeconds(t0)).toBe(0);
    for (let i = 0; i < 4; i++) {
      expect(limiter.recordFailure(t0)).toBe(0);
    }
    // 5th failure triggers 15s cooldown
    expect(limiter.recordFailure(t0)).toBe(15);
    expect(limiter.getRemainingCooldownSeconds(t0 + 5000)).toBe(10);

    limiter.reset();
    expect(limiter.getRemainingCooldownSeconds(t0 + 5000)).toBe(0);
  });
});
