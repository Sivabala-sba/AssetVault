import { getDb } from './client';

export const SETTINGS_KEYS = {
  DISPLAY_NAME: 'displayName',
  NAME_PROMPT_DISMISSED: 'namePromptDismissed',
} as const;

export const settingsRepository = {
  async get(key: string): Promise<string | null> {
    const db = getDb();
    const row = await db.getFirstAsync<{ value?: string | null }>(
      'SELECT * FROM settings WHERE key = ?',
      [key]
    );
    return row && typeof row.value === 'string' ? row.value : null;
  },

  async set(key: string, value: string): Promise<void> {
    const db = getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO settings (key, value, updatedAt)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt`,
      [key, value, now]
    );
  },

  async remove(key: string): Promise<void> {
    const db = getDb();
    await db.runAsync('DELETE FROM settings WHERE key = ?', [key]);
  },

  async clearAll(): Promise<void> {
    const db = getDb();
    await db.execAsync('DELETE FROM settings;');
  },
};
