import {
  MAX_DISPLAY_NAME_LENGTH,
  getTimeOfDayGreetingPeriod,
  resolveImportedDisplayName,
  sanitizeDisplayName,
} from '../../src/logic/profile';
import { initDatabase } from '../../src/db/migrations';
import { SETTINGS_KEYS, settingsRepository } from '../../src/db/settings';

describe('profile logic', () => {
  describe('sanitizeDisplayName', () => {
    it('trims leading and trailing whitespace and collapses internal spaces', () => {
      expect(sanitizeDisplayName('   Karthik   Subramanian   ')).toBe('Karthik Subramanian');
    });

    it('strips control characters', () => {
      expect(sanitizeDisplayName('Karthik\n\t\r\x00')).toBe('Karthik');
    });

    it('caps at 40 characters', () => {
      const longName = 'A'.repeat(60);
      const result = sanitizeDisplayName(longName);
      expect(result).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
      expect(result).toBe('A'.repeat(40));
    });

    it('returns null for empty, whitespace-only, or nullish inputs', () => {
      expect(sanitizeDisplayName('')).toBeNull();
      expect(sanitizeDisplayName('    \n\t  ')).toBeNull();
      expect(sanitizeDisplayName(null)).toBeNull();
      expect(sanitizeDisplayName(undefined)).toBeNull();
    });
  });

  describe('getTimeOfDayGreetingPeriod', () => {
    it('returns morning before 12:00', () => {
      expect(getTimeOfDayGreetingPeriod(new Date(2026, 11, 12, 0, 0))).toBe('morning');
      expect(getTimeOfDayGreetingPeriod(new Date(2026, 11, 12, 11, 59))).toBe('morning');
    });

    it('returns afternoon between 12:00 and 16:59', () => {
      expect(getTimeOfDayGreetingPeriod(new Date(2026, 11, 12, 12, 0))).toBe('afternoon');
      expect(getTimeOfDayGreetingPeriod(new Date(2026, 11, 12, 16, 59))).toBe('afternoon');
    });

    it('returns evening from 17:00 onward', () => {
      expect(getTimeOfDayGreetingPeriod(new Date(2026, 11, 12, 17, 0))).toBe('evening');
      expect(getTimeOfDayGreetingPeriod(new Date(2026, 11, 12, 23, 59))).toBe('evening');
    });
  });

  describe('resolveImportedDisplayName', () => {
    it('restores backup displayName when current device has no name set', () => {
      expect(resolveImportedDisplayName(null, '  Karthik  ')).toBe('Karthik');
      expect(resolveImportedDisplayName('', 'Priya')).toBe('Priya');
      expect(resolveImportedDisplayName('   ', 'Priya')).toBe('Priya');
    });

    it('never overwrites an existing local displayName', () => {
      expect(resolveImportedDisplayName('Siva', 'Karthik')).toBeNull();
    });

    it('returns null if backup has no valid displayName', () => {
      expect(resolveImportedDisplayName(null, null)).toBeNull();
      expect(resolveImportedDisplayName(null, '   ')).toBeNull();
    });
  });
});

describe('settingsRepository', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  beforeEach(async () => {
    await settingsRepository.clearAll();
  });

  it('stores, reads, updates, removes, and clears settings keys', async () => {
    expect(await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME)).toBeNull();

    await settingsRepository.set(SETTINGS_KEYS.DISPLAY_NAME, 'Karthik');
    expect(await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME)).toBe('Karthik');

    await settingsRepository.set(SETTINGS_KEYS.DISPLAY_NAME, 'Siva');
    expect(await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME)).toBe('Siva');

    await settingsRepository.remove(SETTINGS_KEYS.DISPLAY_NAME);
    expect(await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME)).toBeNull();

    await settingsRepository.set(SETTINGS_KEYS.DISPLAY_NAME, 'Meena');
    await settingsRepository.set(SETTINGS_KEYS.NAME_PROMPT_DISMISSED, 'true');
    await settingsRepository.clearAll();
    expect(await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME)).toBeNull();
    expect(await settingsRepository.get(SETTINGS_KEYS.NAME_PROMPT_DISMISSED)).toBeNull();
  });
});
