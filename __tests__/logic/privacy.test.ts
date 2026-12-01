import {
  maskSensitivePaymentDetails,
  encryptTextAtRest,
  decryptTextAtRest,
} from '../../src/logic/privacy';
import { extractDocumentFields } from '../../src/logic/ocrExtraction';
import {
  setPin,
  verifyPin,
  isPinSet,
  disableAppLock,
  getLockConfig,
  setLockConfig,
  getOrCreateMasterKey,
  clearAllSecurityKeys,
} from '../../src/services/security';

describe('Privacy & Security', () => {
  describe('maskSensitivePaymentDetails', () => {
    it('masks 16-digit card numbers, CVV, card expiry, bank account, and UPI IDs', () => {
      const raw = `
        CROMA TAX INVOICE
        Paid via Card: 4532 1234 5678 9012
        Valid Thru: 08/29  CVV: 412
        UPI: rahul.sharma@okicici
        A/c No: 12345678901234
        Grand Total: ₹ 42,990.00
      `;

      const masked = maskSensitivePaymentDetails(raw);
      expect(masked).not.toContain('4532 1234 5678 9012');
      expect(masked).toContain('**** **** **** 9012');
      expect(masked).toContain('CVV: ***');
      expect(masked).toContain('Valid Thru: **/**');
      expect(masked).toContain('****@okicici');
      expect(masked).not.toContain('12345678901234');
      expect(masked).toContain('********1234');
    });

    it('preserves 15-digit IMEI numbers when labeled as IMEI', () => {
      const raw = 'Model: Galaxy S25\nIMEI No: 356938104829104\nCard: 5123-4567-8901-2345';
      const masked = maskSensitivePaymentDetails(raw);
      expect(masked).toContain('356938104829104');
      expect(masked).not.toContain('5123-4567-8901-2345');
      expect(masked).toContain('**** **** **** 2345');
    });

    it('automatically masks sensitive payment details in extractDocumentFields output', () => {
      const raw = 'TAX INVOICE\nCard: 4111 2222 3333 4444\nCVV: 999\nGrand Total: ₹ 15,000';
      const extracted = extractDocumentFields(raw);
      expect(extracted.fullText).not.toContain('4111 2222 3333 4444');
      expect(extracted.fullText).toContain('**** **** **** 4444');
      expect(extracted.fullText).toContain('CVV: ***');
    });
  });

  describe('At-Rest Encryption & Master Key', () => {
    it('encrypts and decrypts text round-trip including Unicode currency', () => {
      const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const iv = 'abcdef0123456789abcdef0123456789';
      const plain = 'LG Split AC • Price ₹42,990 • Serial SN9981';

      const cipher = encryptTextAtRest(plain, key, iv);
      expect(cipher.startsWith('AVENC1:')).toBe(true);
      expect(cipher).not.toContain('SN9981');

      const decrypted = decryptTextAtRest(cipher, key);
      expect(decrypted).toBe(plain);
    });

    it('returns unencrypted legacy strings as-is when decrypting', () => {
      const key = '0123456789abcdef0123456789abcdef';
      expect(decryptTextAtRest('Plain legacy note', key)).toBe('Plain legacy note');
    });
  });

  describe('PIN Lock & Config Service', () => {
    afterEach(async () => {
      await clearAllSecurityKeys();
    });

    it('sets, verifies, updates config, and disables PIN lock', async () => {
      expect(await isPinSet()).toBe(false);
      await setPin('4829');
      expect(await isPinSet()).toBe(true);
      expect(await verifyPin('4829')).toBe(true);
      expect(await verifyPin('1111')).toBe(false);

      const cfg = await setLockConfig({ timeoutSeconds: 60, biometricEnabled: false });
      expect(cfg.timeoutSeconds).toBe(60);
      expect(cfg.biometricEnabled).toBe(false);

      const reloaded = await getLockConfig();
      expect(reloaded.enabled).toBe(true);
      expect(reloaded.timeoutSeconds).toBe(60);

      await disableAppLock();
      expect(await isPinSet()).toBe(false);
      expect((await getLockConfig()).enabled).toBe(false);
    });

    it('generates and caches a 256-bit master key', async () => {
      const k1 = await getOrCreateMasterKey();
      const k2 = await getOrCreateMasterKey();
      expect(k1).toHaveLength(64); // 32 bytes hex
      expect(k1).toBe(k2);
    });
  });
});
