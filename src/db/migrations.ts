import { getDb } from './client';

/**
 * Runs all DDL migrations to create tables if they don't exist.
 * Called once on app startup.
 */
export async function initDatabase(): Promise<void> {
  const db = getDb();

  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS assets (
      id                    TEXT PRIMARY KEY NOT NULL,
      name                  TEXT NOT NULL,
      category              TEXT NOT NULL,
      brand                 TEXT,
      modelNumber           TEXT,
      serialNumber          TEXT,
      imeiNumber            TEXT,
      purchaseDate          TEXT,
      purchasePrice         REAL,
      seller                TEXT,
      invoiceNumber         TEXT,
      location              TEXT,
      warrantyProvider      TEXT,
      warrantyStartDate     TEXT,
      warrantyEndDate       TEXT,
      warrantyDurationMonths INTEGER,
      coverageDetails       TEXT,
      exclusions            TEXT,
      customerCareNumber    TEXT,
      claimInstructions     TEXT,
      registrationNumber    TEXT,
      chassisNumber         TEXT,
      engineNumber          TEXT,
      fuelType              TEXT,
      insuranceProvider     TEXT,
      insurancePolicyNumber TEXT,
      insuranceExpiry       TEXT,
      pucExpiry             TEXT,
      registrationExpiry    TEXT,
      odometerReadings      TEXT DEFAULT '[]',
      notes                 TEXT,
      photos                TEXT NOT NULL DEFAULT '[]',
      createdAt             TEXT NOT NULL,
      updatedAt             TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS asset_documents (
      id            TEXT PRIMARY KEY NOT NULL,
      assetId       TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      title         TEXT,
      type          TEXT NOT NULL,
      fileUri       TEXT NOT NULL,
      extractedText TEXT,
      mimeType      TEXT,
      addedAt       TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_tasks (
      id              TEXT PRIMARY KEY NOT NULL,
      assetId         TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      title           TEXT NOT NULL,
      frequencyMonths INTEGER NOT NULL,
      lastDoneDate    TEXT,
      nextDueDate     TEXT NOT NULL,
      isSuggestion    INTEGER NOT NULL DEFAULT 1,
      reminderId      TEXT
    );

    CREATE TABLE IF NOT EXISTS service_history (
      id                 TEXT PRIMARY KEY NOT NULL,
      assetId            TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      taskId             TEXT,
      date               TEXT NOT NULL,
      serviceProvider    TEXT NOT NULL,
      technicianName     TEXT,
      cost               REAL NOT NULL DEFAULT 0,
      workPerformed      TEXT NOT NULL,
      partsReplaced      TEXT,
      invoiceDocumentId  TEXT,
      beforePhotos       TEXT NOT NULL DEFAULT '[]',
      afterPhotos        TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id               TEXT PRIMARY KEY NOT NULL,
      assetId          TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      title            TEXT NOT NULL,
      type             TEXT NOT NULL,
      dueDate          TEXT NOT NULL,
      alertOffsetsDays TEXT NOT NULL DEFAULT '[60,30,14,3]',
      repeatFrequency  TEXT,
      status           TEXT NOT NULL DEFAULT 'upcoming',
      snoozedUntil     TEXT,
      notificationTime TEXT DEFAULT '09:00'
    );

    CREATE TABLE IF NOT EXISTS warranty_claims (
      id               TEXT PRIMARY KEY NOT NULL,
      assetId          TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      status           TEXT NOT NULL DEFAULT 'draft',
      issueDescription TEXT NOT NULL,
      mediaUris        TEXT NOT NULL DEFAULT '[]',
      packetUri        TEXT,
      notes            TEXT,
      createdAt        TEXT NOT NULL,
      updatedAt        TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key              TEXT PRIMARY KEY NOT NULL,
      value            TEXT,
      updatedAt        TEXT NOT NULL
    );
  `);

  // Safe additive column migrations for existing databases
  const alterStatements = [
    // assets
    `ALTER TABLE assets ADD COLUMN brand TEXT;`,
    `ALTER TABLE assets ADD COLUMN modelNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN serialNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN imeiNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN purchaseDate TEXT;`,
    `ALTER TABLE assets ADD COLUMN purchasePrice REAL;`,
    `ALTER TABLE assets ADD COLUMN seller TEXT;`,
    `ALTER TABLE assets ADD COLUMN invoiceNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN location TEXT;`,
    `ALTER TABLE assets ADD COLUMN warrantyProvider TEXT;`,
    `ALTER TABLE assets ADD COLUMN warrantyStartDate TEXT;`,
    `ALTER TABLE assets ADD COLUMN warrantyEndDate TEXT;`,
    `ALTER TABLE assets ADD COLUMN warrantyDurationMonths INTEGER;`,
    `ALTER TABLE assets ADD COLUMN coverageDetails TEXT;`,
    `ALTER TABLE assets ADD COLUMN exclusions TEXT;`,
    `ALTER TABLE assets ADD COLUMN customerCareNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN claimInstructions TEXT;`,
    `ALTER TABLE assets ADD COLUMN registrationNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN chassisNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN engineNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN fuelType TEXT;`,
    `ALTER TABLE assets ADD COLUMN insuranceProvider TEXT;`,
    `ALTER TABLE assets ADD COLUMN insurancePolicyNumber TEXT;`,
    `ALTER TABLE assets ADD COLUMN insuranceExpiry TEXT;`,
    `ALTER TABLE assets ADD COLUMN pucExpiry TEXT;`,
    `ALTER TABLE assets ADD COLUMN registrationExpiry TEXT;`,
    `ALTER TABLE assets ADD COLUMN odometerReadings TEXT DEFAULT '[]';`,
    `ALTER TABLE assets ADD COLUMN notes TEXT;`,
    `ALTER TABLE assets ADD COLUMN photos TEXT NOT NULL DEFAULT '[]';`,
    `ALTER TABLE assets ADD COLUMN createdAt TEXT;`,
    `ALTER TABLE assets ADD COLUMN updatedAt TEXT;`,
    // asset_documents
    `ALTER TABLE asset_documents ADD COLUMN title TEXT;`,
    `ALTER TABLE asset_documents ADD COLUMN extractedText TEXT;`,
    `ALTER TABLE asset_documents ADD COLUMN mimeType TEXT;`,
    // maintenance_tasks
    `ALTER TABLE maintenance_tasks ADD COLUMN lastDoneDate TEXT;`,
    `ALTER TABLE maintenance_tasks ADD COLUMN isSuggestion INTEGER NOT NULL DEFAULT 1;`,
    `ALTER TABLE maintenance_tasks ADD COLUMN reminderId TEXT;`,
    // service_history
    `ALTER TABLE service_history ADD COLUMN taskId TEXT;`,
    `ALTER TABLE service_history ADD COLUMN technicianName TEXT;`,
    `ALTER TABLE service_history ADD COLUMN cost REAL NOT NULL DEFAULT 0;`,
    `ALTER TABLE service_history ADD COLUMN partsReplaced TEXT;`,
    `ALTER TABLE service_history ADD COLUMN invoiceDocumentId TEXT;`,
    `ALTER TABLE service_history ADD COLUMN beforePhotos TEXT NOT NULL DEFAULT '[]';`,
    `ALTER TABLE service_history ADD COLUMN afterPhotos TEXT NOT NULL DEFAULT '[]';`,
    // reminders
    `ALTER TABLE reminders ADD COLUMN alertOffsetsDays TEXT NOT NULL DEFAULT '[60,30,14,3]';`,
    `ALTER TABLE reminders ADD COLUMN repeatFrequency TEXT;`,
    `ALTER TABLE reminders ADD COLUMN status TEXT NOT NULL DEFAULT 'upcoming';`,
    `ALTER TABLE reminders ADD COLUMN snoozedUntil TEXT;`,
    `ALTER TABLE reminders ADD COLUMN notificationTime TEXT DEFAULT '09:00';`,
    // warranty_claims
    `ALTER TABLE warranty_claims ADD COLUMN status TEXT NOT NULL DEFAULT 'draft';`,
    `ALTER TABLE warranty_claims ADD COLUMN mediaUris TEXT NOT NULL DEFAULT '[]';`,
    `ALTER TABLE warranty_claims ADD COLUMN packetUri TEXT;`,
    `ALTER TABLE warranty_claims ADD COLUMN notes TEXT;`,
  ];
  for (const stmt of alterStatements) {
    try {
      await db.execAsync(stmt);
    } catch {
      // Column already exists or in-memory DB; ignore
    }
  }
}
