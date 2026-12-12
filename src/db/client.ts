/**
 * Database client for AssetVault.
 *
 * Provides a resilient wrapper around expo-sqlite:
 * - If native ExpoSQLite is present (e.g. standard build or compatible client),
 *   it uses the real SQLiteDatabase.
 * - If native ExpoSQLite is unavailable (e.g. running in an Expo Go version whose
 *   native binary does not match the JS SDK package), it catches the module-load
 *   error safely and falls back to a clean in-memory relational store.
 *
 * This ensures the app never crashes on startup with:
 * "Cannot find native module 'ExpoSQLite'"
 */

export interface DatabaseClient {
  execAsync(sql: string): Promise<void>;
  runAsync(
    sql: string,
    params?: unknown[]
  ): Promise<{ lastInsertRowId?: number; changes?: number }>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]>;
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null>;
  withTransaction<T>(fn: () => Promise<T>): Promise<T>;
}

// ─── In-Memory Fallback Implementation ────────────────────────────────────────

class InMemoryDatabase implements DatabaseClient {
  private assets = new Map<string, Record<string, unknown>>();
  private documents = new Map<string, Record<string, unknown>>();
  private maintenance = new Map<string, Record<string, unknown>>();
  private serviceHistory = new Map<string, Record<string, unknown>>();
  private reminders = new Map<string, Record<string, unknown>>();
  private claims = new Map<string, Record<string, unknown>>();
  private settings = new Map<string, Record<string, unknown>>();
  private schemaVersions = new Map<string, Record<string, unknown>>([
    ['1', { version: 1, appliedAt: new Date().toISOString() }],
  ]);

  async execAsync(sql: string): Promise<void> {
    if (sql.includes('DELETE FROM assets') || sql.includes('DELETE FROM reminders')) {
      this.claims.clear();
      this.reminders.clear();
      this.serviceHistory.clear();
      this.maintenance.clear();
      this.documents.clear();
      this.assets.clear();
    }
    if (sql.includes('DELETE FROM settings')) {
      this.settings.clear();
    }
  }

  async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    const snap = {
      assets: new Map(this.assets),
      documents: new Map(this.documents),
      maintenance: new Map(this.maintenance),
      serviceHistory: new Map(this.serviceHistory),
      reminders: new Map(this.reminders),
      claims: new Map(this.claims),
      settings: new Map(this.settings),
    };
    try {
      return await fn();
    } catch (e) {
      this.assets = snap.assets;
      this.documents = snap.documents;
      this.maintenance = snap.maintenance;
      this.serviceHistory = snap.serviceHistory;
      this.reminders = snap.reminders;
      this.claims = snap.claims;
      this.settings = snap.settings;
      throw e;
    }
  }

  async runAsync(
    sql: string,
    params: unknown[] = []
  ): Promise<{ lastInsertRowId?: number; changes?: number }> {
    const cleanSql = sql.trim().toUpperCase();

    // INSERT INTO assets
    if (cleanSql.startsWith('INSERT INTO ASSETS')) {
      const colMatch = sql.match(/INSERT INTO assets\s*\(([^)]+)\)/i);
      if (colMatch) {
        const cols = colMatch[1].split(',').map((c) => c.trim());
        const row: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx];
        });
        if (row.id) {
          this.assets.set(row.id as string, row);
        }
      }
      return { lastInsertRowId: 1, changes: 1 };
    }

    // UPDATE assets
    if (cleanSql.startsWith('UPDATE ASSETS SET')) {
      const id = params[params.length - 1] as string;
      const existing = this.assets.get(id) || {};
      const setMatch = sql.match(/SET\s+([\s\S]+?)\s+WHERE id=\?/i);
      if (setMatch) {
        const assignPairs = setMatch[1].split(',').map((p) => p.trim());
        assignPairs.forEach((pair, idx) => {
          const colName = pair.split('=')[0].trim();
          existing[colName] = params[idx];
        });
        this.assets.set(id, { ...existing, id });
      }
      return { changes: 1 };
    }

    // DELETE FROM assets WHERE id = ?
    if (cleanSql.startsWith('DELETE FROM ASSETS WHERE ID = ?')) {
      const id = params[0] as string;
      this.assets.delete(id);
      // Cascade delete related records
      for (const [k, v] of this.documents.entries()) {
        if (v.assetId === id) this.documents.delete(k);
      }
      for (const [k, v] of this.maintenance.entries()) {
        if (v.assetId === id) this.maintenance.delete(k);
      }
      for (const [k, v] of this.serviceHistory.entries()) {
        if (v.assetId === id) this.serviceHistory.delete(k);
      }
      for (const [k, v] of this.reminders.entries()) {
        if (v.assetId === id) this.reminders.delete(k);
      }
      return { changes: 1 };
    }

    // INSERT INTO asset_documents
    if (cleanSql.startsWith('INSERT INTO ASSET_DOCUMENTS')) {
      const colMatch = sql.match(/INSERT INTO asset_documents\s*\(([^)]+)\)/i);
      if (colMatch) {
        const cols = colMatch[1].split(',').map((c) => c.trim());
        const row: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx];
        });
        if (row.id) this.documents.set(row.id as string, row);
      }
      return { changes: 1 };
    }

    // UPDATE asset_documents
    if (cleanSql.startsWith('UPDATE ASSET_DOCUMENTS SET')) {
      const id = params[params.length - 1] as string;
      const existing = this.documents.get(id) || {};
      const setMatch = sql.match(/SET\s+([\s\S]+?)\s+WHERE id\s*=\s*\?/i);
      if (setMatch) {
        const assignPairs = setMatch[1].split(',').map((p) => p.trim());
        assignPairs.forEach((pair, idx) => {
          const colName = pair.split('=')[0].trim();
          existing[colName] = params[idx];
        });
        this.documents.set(id, { ...existing, id });
      }
      return { changes: 1 };
    }

    // DELETE FROM asset_documents WHERE id = ?
    if (cleanSql.startsWith('DELETE FROM ASSET_DOCUMENTS WHERE ID')) {
      const id = params[0] as string;
      this.documents.delete(id);
      return { changes: 1 };
    }

    // INSERT INTO maintenance_tasks
    if (cleanSql.startsWith('INSERT INTO MAINTENANCE_TASKS')) {
      const colMatch = sql.match(/INSERT INTO maintenance_tasks\s*\(([^)]+)\)/i);
      if (colMatch) {
        const cols = colMatch[1].split(',').map((c) => c.trim());
        const row: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx];
        });
        if (row.id) this.maintenance.set(row.id as string, row);
      }
      return { changes: 1 };
    }

    // UPDATE maintenance_tasks
    if (cleanSql.startsWith('UPDATE MAINTENANCE_TASKS SET')) {
      const id = params[params.length - 1] as string;
      const existing = this.maintenance.get(id) || {};
      const setMatch = sql.match(/SET\s+([\s\S]+?)\s+WHERE id\s*=\s*\?/i);
      if (setMatch) {
        const assignPairs = setMatch[1].split(',').map((p) => p.trim());
        assignPairs.forEach((pair, idx) => {
          const colName = pair.split('=')[0].trim();
          existing[colName] = params[idx];
        });
        this.maintenance.set(id, { ...existing, id });
      }
      return { changes: 1 };
    }

    // DELETE FROM maintenance_tasks WHERE id = ?
    if (cleanSql.startsWith('DELETE FROM MAINTENANCE_TASKS WHERE ID')) {
      const id = params[0] as string;
      this.maintenance.delete(id);
      return { changes: 1 };
    }

    // INSERT INTO service_history
    if (cleanSql.startsWith('INSERT INTO SERVICE_HISTORY')) {
      const colMatch = sql.match(/INSERT INTO service_history\s*\(([^)]+)\)/i);
      if (colMatch) {
        const cols = colMatch[1].split(',').map((c) => c.trim());
        const row: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx];
        });
        if (row.id) this.serviceHistory.set(row.id as string, row);
      }
      return { changes: 1 };
    }

    // DELETE FROM service_history WHERE id = ?
    if (cleanSql.startsWith('DELETE FROM SERVICE_HISTORY WHERE ID')) {
      const id = params[0] as string;
      this.serviceHistory.delete(id);
      return { changes: 1 };
    }

    // INSERT INTO reminders
    if (cleanSql.startsWith('INSERT INTO REMINDERS')) {
      const colMatch = sql.match(/INSERT INTO reminders\s*\(([^)]+)\)/i);
      if (colMatch) {
        const cols = colMatch[1].split(',').map((c) => c.trim());
        const row: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx];
        });
        if (row.id) this.reminders.set(row.id as string, row);
      }
      return { changes: 1 };
    }

    // UPDATE reminders
    if (cleanSql.startsWith('UPDATE REMINDERS SET')) {
      const id = params[params.length - 1] as string;
      const existing = this.reminders.get(id) || {};
      const setMatch = sql.match(/SET\s+([\s\S]+?)\s+WHERE id\s*=\s*\?/i);
      if (setMatch) {
        const assignPairs = setMatch[1].split(',').map((p) => p.trim());
        assignPairs.forEach((pair, idx) => {
          const colName = pair.split('=')[0].trim();
          existing[colName] = params[idx];
        });
        this.reminders.set(id, { ...existing, id });
      }
      return { changes: 1 };
    }

    // DELETE FROM reminders WHERE id = ?
    if (cleanSql.startsWith('DELETE FROM REMINDERS WHERE ID')) {
      const id = params[0] as string;
      this.reminders.delete(id);
      return { changes: 1 };
    }

    // DELETE FROM reminders (all)
    if (cleanSql === 'DELETE FROM REMINDERS') {
      this.reminders.clear();
      return { changes: 1 };
    }

    // INSERT INTO warranty_claims
    if (cleanSql.startsWith('INSERT INTO WARRANTY_CLAIMS')) {
      const colMatch = sql.match(/INSERT INTO warranty_claims\s*\(([^)]+)\)/i);
      if (colMatch) {
        const cols = colMatch[1].split(',').map((c) => c.trim());
        const row: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx];
        });
        if (row.id) this.claims.set(row.id as string, row);
      }
      return { changes: 1 };
    }

    // UPDATE warranty_claims
    if (cleanSql.startsWith('UPDATE WARRANTY_CLAIMS')) {
      const id = params[params.length - 1] as string;
      const existing = this.claims.get(id) || {};
      const setMatch = sql.match(/SET\s+([\s\S]+?)\s+WHERE id\s*=\s*\?/i);
      if (setMatch) {
        const assignPairs = setMatch[1].split(',').map((p) => p.trim());
        assignPairs.forEach((pair, idx) => {
          const colName = pair.split('=')[0].trim();
          existing[colName] = params[idx];
        });
        this.claims.set(id, { ...existing, id });
      }
      return { changes: 1 };
    }

    // DELETE FROM warranty_claims WHERE id = ?
    if (cleanSql.startsWith('DELETE FROM WARRANTY_CLAIMS WHERE ID')) {
      const id = params[0] as string;
      this.claims.delete(id);
      return { changes: 1 };
    }

    // INSERT / UPSERT INTO settings
    if (cleanSql.startsWith('INSERT INTO SETTINGS')) {
      const key = params[0] as string;
      const value = params[1] as string | null;
      const updatedAt = params[2] as string;
      if (key) {
        this.settings.set(key, { key, value, updatedAt });
      }
      return { lastInsertRowId: 1, changes: 1 };
    }

    // DELETE FROM settings WHERE key = ?
    if (cleanSql.startsWith('DELETE FROM SETTINGS WHERE KEY')) {
      const key = params[0] as string;
      this.settings.delete(key);
      return { changes: 1 };
    }

    // DELETE FROM settings (all)
    if (cleanSql === 'DELETE FROM SETTINGS') {
      this.settings.clear();
      return { changes: 1 };
    }

    // INSERT INTO schema_versions
    if (cleanSql.startsWith('INSERT INTO SCHEMA_VERSIONS')) {
      const ver = params[0] as number;
      this.schemaVersions.set(String(ver), { version: ver, appliedAt: params[1] });
      return { changes: 1 };
    }

    return { changes: 0 };
  }

  async getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    const cleanSql = sql.trim().toUpperCase();

    // SELECT * FROM assets ORDER BY createdAt DESC
    if (cleanSql.startsWith('SELECT * FROM ASSETS')) {
      const rows = Array.from(this.assets.values());
      rows.sort((a, b) => {
        const d1 = new Date((b.createdAt as string) || 0).getTime();
        const d2 = new Date((a.createdAt as string) || 0).getTime();
        return d1 - d2;
      });
      return rows as unknown as T[];
    }

    // SELECT * FROM asset_documents WHERE assetId = ?
    if (cleanSql.startsWith('SELECT * FROM ASSET_DOCUMENTS')) {
      const assetId = params[0] as string;
      const rows = Array.from(this.documents.values()).filter(
        (r) => r.assetId === assetId
      );
      return rows as unknown as T[];
    }

    // SELECT * FROM maintenance_tasks WHERE assetId = ?
    if (cleanSql.startsWith('SELECT * FROM MAINTENANCE_TASKS')) {
      const assetId = params[0] as string;
      const rows = Array.from(this.maintenance.values()).filter(
        (r) => r.assetId === assetId
      );
      return rows as unknown as T[];
    }

    // SELECT * FROM service_history WHERE assetId = ?
    if (cleanSql.startsWith('SELECT * FROM SERVICE_HISTORY')) {
      const assetId = params[0] as string;
      const rows = Array.from(this.serviceHistory.values()).filter(
        (r) => r.assetId === assetId
      );
      return rows as unknown as T[];
    }

    // SELECT * FROM warranty_claims
    if (cleanSql.startsWith('SELECT * FROM WARRANTY_CLAIMS')) {
      let rows = Array.from(this.claims.values());
      if (cleanSql.includes('WHERE ASSETID')) {
        const assetId = params[0] as string;
        rows = rows.filter((r) => r.assetId === assetId);
      }
      rows.sort((a, b) => {
        const d1 = new Date((b.createdAt as string) || 0).getTime();
        const d2 = new Date((a.createdAt as string) || 0).getTime();
        return d1 - d2;
      });
      return rows as unknown as T[];
    }

    // SELECT * FROM reminders
    if (cleanSql.startsWith('SELECT * FROM REMINDERS')) {
      let rows = Array.from(this.reminders.values());
      if (cleanSql.includes('WHERE ASSETID')) {
        const assetId = params[0] as string;
        rows = rows.filter((r) => r.assetId === assetId);
      }
      rows.sort((a, b) => {
        const d1 = new Date((a.dueDate as string) || 0).getTime();
        const d2 = new Date((b.dueDate as string) || 0).getTime();
        return d1 - d2;
      });
      return rows as unknown as T[];
    }

    return [];
  }

  async getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const cleanSql = sql.trim().toUpperCase();

    // SELECT COUNT(*) as count FROM assets
    if (cleanSql.includes('COUNT(*)') && cleanSql.includes('FROM ASSETS')) {
      return { count: this.assets.size } as unknown as T;
    }

    // SELECT COUNT(*) as count FROM reminders
    if (cleanSql.includes('COUNT(*)') && cleanSql.includes('FROM REMINDERS')) {
      return { count: this.reminders.size } as unknown as T;
    }

    // SELECT MAX(version) as version FROM schema_versions
    if (cleanSql.includes('MAX(VERSION)') || cleanSql.includes('SCHEMA_VERSIONS')) {
      return { version: 1 } as unknown as T;
    }

    // SELECT * FROM assets WHERE id = ?
    if (cleanSql.startsWith('SELECT * FROM ASSETS WHERE ID')) {
      const id = params[0] as string;
      const row = this.assets.get(id);
      return (row ? { ...row } : null) as unknown as T;
    }

    // SELECT * FROM reminders WHERE id = ?
    if (cleanSql.startsWith('SELECT * FROM REMINDERS WHERE ID')) {
      const id = params[0] as string;
      const row = this.reminders.get(id);
      return (row ? { ...row } : null) as unknown as T;
    }

    // SELECT * FROM warranty_claims WHERE id = ?
    if (cleanSql.startsWith('SELECT * FROM WARRANTY_CLAIMS WHERE ID')) {
      const id = params[0] as string;
      const row = this.claims.get(id);
      return (row ? { ...row } : null) as unknown as T;
    }

    // SELECT * FROM asset_documents WHERE id = ?
    if (cleanSql.startsWith('SELECT * FROM ASSET_DOCUMENTS WHERE ID')) {
      const id = params[0] as string;
      const row = this.documents.get(id);
      return (row ? { ...row } : null) as unknown as T;
    }

    // SELECT * FROM settings WHERE key = ?
    if (cleanSql.startsWith('SELECT * FROM SETTINGS WHERE KEY')) {
      const key = params[0] as string;
      const row = this.settings.get(key);
      return (row ? { ...row } : null) as unknown as T;
    }

    return null;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

let dbInstance: DatabaseClient | null = null;

function tryOpenRealSqlite(): DatabaseClient | null {
  if (typeof process !== 'undefined' && process.env?.JEST_WORKER_ID) {
    return null;
  }
  try {
    // Check if native ExpoSQLite module exists before requiring expo-sqlite
    const { requireOptionalNativeModule } = require('expo-modules-core');
    const nativeSqlite = requireOptionalNativeModule('ExpoSQLite');
    if (!nativeSqlite) {
      return null;
    }

    const SQLite = require('expo-sqlite');
    if (!SQLite || typeof SQLite.openDatabaseSync !== 'function') {
      return null;
    }

    const db = SQLite.openDatabaseSync('assetvault.db');
    const sanitizeParams = (params: unknown[] = []) =>
      params.map((p) => (p === undefined ? null : p));
    return {
      execAsync: (sql: string) => db.execAsync(sql),
      runAsync: (sql: string, params: unknown[] = []) =>
        db.runAsync(sql, sanitizeParams(params)),
      getAllAsync: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        db.getAllAsync(sql, sanitizeParams(params)) as Promise<T[]>,
      getFirstAsync: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        db.getFirstAsync(sql, sanitizeParams(params)) as Promise<T | null>,
      withTransaction: async <T>(fn: () => Promise<T>): Promise<T> => {
        await db.execAsync('BEGIN TRANSACTION');
        try {
          const result = await fn();
          await db.execAsync('COMMIT');
          return result;
        } catch (e) {
          try {
            await db.execAsync('ROLLBACK');
          } catch {}
          throw e;
        }
      },
    };
  } catch (e) {
    console.warn('ExpoSQLite unavailable, falling back to InMemoryDatabase:', e);
    return null;
  }
}

export function getDb(): DatabaseClient {
  if (dbInstance) return dbInstance;
  dbInstance = tryOpenRealSqlite() ?? new InMemoryDatabase();
  return dbInstance;
}
