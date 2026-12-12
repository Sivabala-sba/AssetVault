import { isValid, parseISO, startOfDay } from 'date-fns';
import { sanitizeDisplayName } from './profile';
import type {
  Asset,
  AssetCategory,
  AssetDocument,
  DocumentType,
  MaintenanceTask,
  Reminder,
  ReminderStatus,
  ReminderType,
  ServiceHistoryEntry,
  WarrantyClaim,
  WarrantyClaimStatus,
} from '../types/models';

export const MAX_BACKUP_ZIP_BYTES = 120 * 1024 * 1024; // 120 MB safe limit for mid-range phones
export const MAX_ZIP_ENTRY_BYTES = 50 * 1024 * 1024; // 50 MB per extracted entry
export const SUPPORTED_SCHEMA_VERSION = 2;

export type BackupImportMode = 'merge' | 'replace';

export type BackupErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_ZIP'
  | 'NOT_ASSETVAULT_BACKUP'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'UNSAFE_ZIP_ENTRY'
  | 'MISSING_DOCUMENTS';

export class BackupValidationError extends Error {
  constructor(
    public readonly code: BackupErrorCode,
    message: string,
    public readonly details?: string[]
  ) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

export interface BackupCounts {
  assets: number;
  documents: number;
  reminders: number;
  serviceHistory: number;
  claims: number;
}

export interface NormalizedBackup {
  appName: string;
  schemaVersion: number;
  appVersion?: string;
  exportedAt: string;
  displayName?: string;
  counts: BackupCounts;
  assets: Asset[];
  reminders: Reminder[];
  warrantyClaims: WarrantyClaim[];
}

export interface MergeSummary {
  added: number;
  updated: number;
  skipped: number;
}

const VALID_CATEGORIES = new Set<AssetCategory>([
  'homeAppliance',
  'electronics',
  'vehicle',
  'furniture',
  'homeEquipment',
  'tools',
  'importantDocument',
]);

const VALID_DOC_TYPES = new Set<DocumentType>([
  'invoice',
  'warrantyCard',
  'productLabel',
  'manual',
  'insurance',
  'serviceReceipt',
  'registrationCertificate',
  'other',
]);

const VALID_REMINDER_TYPES = new Set<ReminderType>([
  'warrantyExpiry',
  'maintenanceDue',
  'insuranceRenewal',
  'amcRenewal',
  'custom',
]);

const VALID_CLAIM_STATUSES = new Set<WarrantyClaimStatus>([
  'draft',
  'submitted',
  'resolved',
]);

/**
 * Guards against zip-slip path traversal and unsafe entry names.
 */
export function isSafeZipEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0')) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(entryPath)) return false;
  const normalized = entryPath.replace(/\\/g, '/');
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '..')) return false;
  return true;
}

/**
 * Validates that all zip entry paths are safe.
 */
export function assertSafeZipEntries(entryPaths: string[]): void {
  for (const p of entryPaths) {
    if (!isSafeZipEntryPath(p)) {
      throw new BackupValidationError(
        'UNSAFE_ZIP_ENTRY',
        `Unsafe zip entry detected: ${p}`,
        [p]
      );
    }
  }
}

/**
 * Resolves the zip entry path for a document, supporting both v2 (`documents/<id>.<ext>` stored in fileUri)
 * and v1 legacy exports (where fileUri may be `documents/doc-other.ext` or `file://.../doc.ext` while zip has `documents/<doc.id>.<ext>`).
 */
export function resolveZipEntryForDocument(
  doc: Pick<AssetDocument, 'id' | 'fileUri'>,
  availableEntries: Set<string>
): string | null {
  if (doc.fileUri && availableEntries.has(doc.fileUri)) {
    return doc.fileUri;
  }
  const clean = (doc.fileUri || '').split('?')[0];
  const ext = clean.includes('.') ? clean.split('.').pop()?.toLowerCase() : undefined;
  if (ext) {
    const byId = `documents/${doc.id}.${ext}`;
    if (availableEntries.has(byId)) return byId;
  }
  // Fallback: match any entry in documents/ starting with doc.id + '.'
  const prefix = `documents/${doc.id}.`;
  for (const entry of availableEntries) {
    if (entry.startsWith(prefix)) return entry;
  }
  return null;
}

/**
 * Rewrites a stored relative path using a map of `zipEntryPath -> newLocalRelativePath`.
 */
export function rewriteBackupPath(
  originalPath: string | undefined,
  rewrittenMap: Map<string, string>,
  fallbackEntry?: string | null
): string | undefined {
  if (!originalPath) return originalPath;
  if (rewrittenMap.has(originalPath)) {
    return rewrittenMap.get(originalPath);
  }
  if (fallbackEntry && rewrittenMap.has(fallbackEntry)) {
    return rewrittenMap.get(fallbackEntry);
  }
  return originalPath;
}

function normalizeString(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function normalizeNumber(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function normalizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

export function isReminderPastDue(
  dueDate: string,
  referenceDate: Date = new Date()
): boolean {
  const parsed = parseISO(dueDate);
  if (!isValid(parsed)) return false;
  return startOfDay(parsed).getTime() < startOfDay(referenceDate).getTime();
}

/**
 * Normalizes a reminder's status on import:
 * - Preserves 'snoozed', 'completed', and 'skipped'
 * - Returns 'upcoming' otherwise (past-due dates are categorized as Overdue in UI and skipped during scheduling)
 */
export function normalizeImportedReminderStatus(
  status: unknown
): ReminderStatus {
  if (status === 'completed') return 'completed';
  if (status === 'snoozed') return 'snoozed';
  if (status === 'skipped') return 'skipped';
  return 'upcoming';
}

function normalizeReminder(raw: any, fallbackAssetId?: string): Reminder | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  const dueDate = typeof raw.dueDate === 'string' && raw.dueDate ? raw.dueDate : new Date().toISOString().slice(0, 10);
  const offsets = Array.isArray(raw.alertOffsetsDays)
    ? raw.alertOffsetsDays.filter((n: unknown): n is number => typeof n === 'number' && Number.isFinite(n))
    : [60, 30, 14, 3];

  return {
    id: raw.id,
    assetId: typeof raw.assetId === 'string' && raw.assetId ? raw.assetId : fallbackAssetId || 'general',
    title: typeof raw.title === 'string' && raw.title ? raw.title : 'Reminder',
    type: VALID_REMINDER_TYPES.has(raw.type) ? raw.type : 'custom',
    dueDate,
    alertOffsetsDays: offsets.length > 0 ? offsets : [60, 30, 14, 3],
    repeatFrequency:
      raw.repeatFrequency === 'monthly' || raw.repeatFrequency === 'yearly'
        ? raw.repeatFrequency
        : undefined,
    status: normalizeImportedReminderStatus(raw.status),
    snoozedUntil: normalizeString(raw.snoozedUntil),
    notificationTime: normalizeString(raw.notificationTime) || '09:00',
  };
}

function normalizeDocument(raw: any, assetId: string): AssetDocument | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  if (typeof raw.fileUri !== 'string' || !raw.fileUri) {
    return null;
  }
  return {
    id: raw.id,
    assetId,
    title: normalizeString(raw.title),
    type: VALID_DOC_TYPES.has(raw.type) ? raw.type : 'other',
    fileUri: raw.fileUri,
    extractedText: normalizeString(raw.extractedText),
    mimeType: normalizeString(raw.mimeType),
    addedAt: normalizeString(raw.addedAt) || new Date().toISOString(),
  };
}

function normalizeMaintenanceTask(raw: any, assetId: string): MaintenanceTask | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  return {
    id: raw.id,
    assetId,
    title: typeof raw.title === 'string' && raw.title ? raw.title : 'Maintenance Task',
    frequencyMonths: normalizeNumber(raw.frequencyMonths) ?? 6,
    lastDoneDate: normalizeString(raw.lastDoneDate),
    nextDueDate: normalizeString(raw.nextDueDate) || new Date().toISOString().slice(0, 10),
    isSuggestion: Boolean(raw.isSuggestion),
    reminderId: normalizeString(raw.reminderId),
  };
}

function normalizeServiceEntry(raw: any, assetId: string): ServiceHistoryEntry | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  return {
    id: raw.id,
    assetId,
    taskId: normalizeString(raw.taskId),
    date: normalizeString(raw.date) || new Date().toISOString().slice(0, 10),
    serviceProvider: normalizeString(raw.serviceProvider) || 'Service Center',
    technicianName: normalizeString(raw.technicianName),
    cost: normalizeNumber(raw.cost) ?? 0,
    workPerformed: normalizeString(raw.workPerformed) || '',
    partsReplaced: normalizeString(raw.partsReplaced),
    invoiceDocumentId: normalizeString(raw.invoiceDocumentId),
    beforePhotos: normalizeStringArray(raw.beforePhotos),
    afterPhotos: normalizeStringArray(raw.afterPhotos),
  };
}

function normalizeClaim(raw: any): WarrantyClaim | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  if (typeof raw.assetId !== 'string' || !raw.assetId) {
    return null;
  }
  const now = new Date().toISOString();
  return {
    id: raw.id,
    assetId: raw.assetId,
    status: VALID_CLAIM_STATUSES.has(raw.status) ? raw.status : 'draft',
    issueDescription: typeof raw.issueDescription === 'string' ? raw.issueDescription : '',
    mediaUris: normalizeStringArray(raw.mediaUris),
    packetUri: normalizeString(raw.packetUri),
    notes: normalizeString(raw.notes),
    createdAt: normalizeString(raw.createdAt) || now,
    updatedAt: normalizeString(raw.updatedAt) || normalizeString(raw.createdAt) || now,
  };
}

function normalizeAsset(raw: any): Asset | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  const now = new Date().toISOString();
  const id = raw.id;

  const documents = Array.isArray(raw.documents)
    ? raw.documents.map((d: any) => normalizeDocument(d, id)).filter(Boolean) as AssetDocument[]
    : [];
  const maintenanceTasks = Array.isArray(raw.maintenanceTasks)
    ? raw.maintenanceTasks.map((t: any) => normalizeMaintenanceTask(t, id)).filter(Boolean) as MaintenanceTask[]
    : [];
  const serviceHistory = Array.isArray(raw.serviceHistory)
    ? raw.serviceHistory.map((s: any) => normalizeServiceEntry(s, id)).filter(Boolean) as ServiceHistoryEntry[]
    : [];
  const reminders = Array.isArray(raw.reminders)
    ? raw.reminders.map((r: any) => normalizeReminder(r, id)).filter(Boolean) as Reminder[]
    : [];

  return {
    id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : 'Unnamed Asset',
    category: VALID_CATEGORIES.has(raw.category) ? raw.category : 'electronics',
    brand: normalizeString(raw.brand),
    modelNumber: normalizeString(raw.modelNumber),
    serialNumber: normalizeString(raw.serialNumber),
    imeiNumber: normalizeString(raw.imeiNumber),
    purchaseDate: normalizeString(raw.purchaseDate),
    purchasePrice: normalizeNumber(raw.purchasePrice),
    seller: normalizeString(raw.seller),
    invoiceNumber: normalizeString(raw.invoiceNumber),
    location: normalizeString(raw.location),
    warrantyProvider: normalizeString(raw.warrantyProvider),
    warrantyStartDate: normalizeString(raw.warrantyStartDate),
    warrantyEndDate: normalizeString(raw.warrantyEndDate),
    warrantyDurationMonths: normalizeNumber(raw.warrantyDurationMonths),
    coverageDetails: normalizeString(raw.coverageDetails),
    exclusions: normalizeString(raw.exclusions),
    customerCareNumber: normalizeString(raw.customerCareNumber),
    claimInstructions: normalizeString(raw.claimInstructions),
    registrationNumber: normalizeString(raw.registrationNumber),
    chassisNumber: normalizeString(raw.chassisNumber),
    engineNumber: normalizeString(raw.engineNumber),
    fuelType: normalizeString(raw.fuelType),
    insuranceProvider: normalizeString(raw.insuranceProvider),
    insurancePolicyNumber: normalizeString(raw.insurancePolicyNumber),
    insuranceExpiry: normalizeString(raw.insuranceExpiry),
    pucExpiry: normalizeString(raw.pucExpiry),
    registrationExpiry: normalizeString(raw.registrationExpiry),
    odometerReadings: Array.isArray(raw.odometerReadings) ? raw.odometerReadings : [],
    notes: normalizeString(raw.notes),
    photos: normalizeStringArray(raw.photos),
    documents,
    maintenanceTasks,
    serviceHistory,
    reminders,
    createdAt: normalizeString(raw.createdAt) || now,
    updatedAt: normalizeString(raw.updatedAt) || normalizeString(raw.createdAt) || now,
  };
}

/**
 * Parses, validates, deduplicates, and normalizes `assetvault-backup.json`
 * (supporting both v1 legacy exports and v2 manifest exports).
 */
export function parseAndValidateBackupPayload(rawText: string): NormalizedBackup {
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new BackupValidationError(
      'NOT_ASSETVAULT_BACKUP',
      'Backup JSON is malformed or unreadable.'
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new BackupValidationError(
      'NOT_ASSETVAULT_BACKUP',
      'This file is not a valid AssetVault backup.'
    );
  }

  const appName = parsed.appName || parsed.app;
  if (appName !== 'AssetVault' || !Array.isArray(parsed.assets)) {
    throw new BackupValidationError(
      'NOT_ASSETVAULT_BACKUP',
      'This zip does not match the AssetVault backup format.'
    );
  }

  // Determine schemaVersion (treat old exports with version: 1 and no schemaVersion as 1)
  const schemaVersion =
    typeof parsed.schemaVersion === 'number'
      ? parsed.schemaVersion
      : typeof parsed.version === 'number'
      ? parsed.version
      : 1;

  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new BackupValidationError(
      'NOT_ASSETVAULT_BACKUP',
      'Invalid backup schema version.'
    );
  }

  if (schemaVersion > SUPPORTED_SCHEMA_VERSION) {
    throw new BackupValidationError(
      'UNSUPPORTED_SCHEMA_VERSION',
      'Update the app to import this backup.'
    );
  }

  // Normalize assets (deduplicate by id)
  const assetMap = new Map<string, Asset>();
  for (const rawAsset of parsed.assets) {
    const asset = normalizeAsset(rawAsset);
    if (asset) {
      assetMap.set(asset.id, asset);
    }
  }
  const assets = Array.from(assetMap.values());

  // Deduplicate reminders across asset.reminders and top-level parsed.reminders
  const reminderMap = new Map<string, Reminder>();
  for (const asset of assets) {
    for (const rem of asset.reminders || []) {
      reminderMap.set(rem.id, rem);
    }
  }
  if (Array.isArray(parsed.reminders)) {
    for (const rawRem of parsed.reminders) {
      const rem = normalizeReminder(rawRem);
      if (rem) {
        reminderMap.set(rem.id, rem);
      }
    }
  }
  const reminders = Array.from(reminderMap.values());

  // Deduplicate warrantyClaims by id
  const claimMap = new Map<string, WarrantyClaim>();
  if (Array.isArray(parsed.warrantyClaims)) {
    for (const rawClaim of parsed.warrantyClaims) {
      const claim = normalizeClaim(rawClaim);
      if (claim) {
        claimMap.set(claim.id, claim);
      }
    }
  }
  const warrantyClaims = Array.from(claimMap.values());

  const totalDocs = assets.reduce((sum, a) => sum + (a.documents?.length || 0), 0);
  const totalServiceHistory = assets.reduce(
    (sum, a) => sum + (a.serviceHistory?.length || 0),
    0
  );

  return {
    appName: 'AssetVault',
    schemaVersion,
    appVersion: normalizeString(parsed.appVersion),
    exportedAt: normalizeString(parsed.exportedAt) || new Date().toISOString(),
    displayName: sanitizeDisplayName(parsed.displayName) ?? undefined,
    counts: {
      assets: assets.length,
      documents: totalDocs,
      reminders: reminders.length,
      serviceHistory: totalServiceHistory,
      claims: warrantyClaims.length,
    },
    assets,
    reminders,
    warrantyClaims,
  };
}

/**
 * Checks that all referenced document/media files exist in the zip archive.
 * Returns a map of `zipEntryPath -> folder ('documents' | 'media')`,
 * and throws MISSING_DOCUMENTS if any required document is missing.
 */
export function validateReferencedFilesInZip(
  backup: NormalizedBackup,
  availableEntries: Set<string>
): {
  entriesToExtract: Map<string, 'documents' | 'media'>;
  docEntryByDocId: Map<string, string>;
} {
  const entriesToExtract = new Map<string, 'documents' | 'media'>();
  const docEntryByDocId = new Map<string, string>();
  const missing: string[] = [];

  for (const asset of backup.assets) {
    for (const doc of asset.documents || []) {
      const entry = resolveZipEntryForDocument(doc, availableEntries);
      if (!entry) {
        missing.push(doc.title || doc.fileUri || doc.id);
      } else {
        entriesToExtract.set(entry, 'documents');
        docEntryByDocId.set(doc.id, entry);
      }
    }

    for (const photo of asset.photos || []) {
      if (photo.startsWith('media/') || photo.startsWith('documents/')) {
        if (!availableEntries.has(photo)) {
          missing.push(photo);
        } else {
          entriesToExtract.set(photo, photo.startsWith('documents/') ? 'documents' : 'media');
        }
      }
    }

    for (const entry of asset.serviceHistory || []) {
      for (const uri of [...(entry.beforePhotos || []), ...(entry.afterPhotos || [])]) {
        if (uri.startsWith('media/') || uri.startsWith('documents/')) {
          if (!availableEntries.has(uri)) {
            missing.push(uri);
          } else {
            entriesToExtract.set(uri, uri.startsWith('documents/') ? 'documents' : 'media');
          }
        }
      }
    }
  }

  for (const claim of backup.warrantyClaims) {
    for (const uri of claim.mediaUris || []) {
      if (uri.startsWith('media/') || uri.startsWith('documents/')) {
        if (!availableEntries.has(uri)) {
          missing.push(uri);
        } else {
          entriesToExtract.set(uri, uri.startsWith('documents/') ? 'documents' : 'media');
        }
      }
    }
    if (
      claim.packetUri &&
      (claim.packetUri.startsWith('media/') || claim.packetUri.startsWith('documents/'))
    ) {
      if (!availableEntries.has(claim.packetUri)) {
        missing.push(claim.packetUri);
      } else {
        entriesToExtract.set(
          claim.packetUri,
          claim.packetUri.startsWith('documents/') ? 'documents' : 'media'
        );
      }
    }
  }

  if (missing.length > 0) {
    throw new BackupValidationError(
      'MISSING_DOCUMENTS',
      `Missing ${missing.length} referenced file(s) in backup.`,
      missing
    );
  }

  return { entriesToExtract, docEntryByDocId };
}

/**
 * Compares two ISO timestamps (`incoming` vs `existing`).
 * Returns true if `incoming` is strictly newer than `existing`.
 */
export function isIncomingNewer(incomingUpdatedAt?: string, existingUpdatedAt?: string): boolean {
  const inTime = incomingUpdatedAt ? Date.parse(incomingUpdatedAt) : NaN;
  const exTime = existingUpdatedAt ? Date.parse(existingUpdatedAt) : NaN;
  if (!Number.isFinite(inTime)) return false;
  if (!Number.isFinite(exTime)) return true;
  return inTime > exTime;
}

/**
 * Plans MERGE operations against existing records so callers & unit tests
 * can verify added / updated / skipped counts deterministically.
 */
export function planMergeDecisions(
  backup: NormalizedBackup,
  existingAssets: Map<string, string>, // id -> updatedAt
  existingReminderIds: Set<string>,
  existingClaims: Map<string, string> // id -> updatedAt
): {
  assetsToInsert: Asset[];
  assetsToUpdate: Asset[];
  remindersToInsert: Reminder[];
  claimsToUpsert: WarrantyClaim[];
  summary: MergeSummary;
} {
  let added = 0;
  let updated = 0;
  let skipped = 0;

  const assetsToInsert: Asset[] = [];
  const assetsToUpdate: Asset[] = [];

  for (const asset of backup.assets) {
    if (!existingAssets.has(asset.id)) {
      assetsToInsert.push(asset);
      added += 1;
    } else if (isIncomingNewer(asset.updatedAt, existingAssets.get(asset.id))) {
      assetsToUpdate.push(asset);
      updated += 1;
    } else {
      skipped += 1;
    }
  }

  const remindersToInsert: Reminder[] = [];
  for (const rem of backup.reminders) {
    if (!existingReminderIds.has(rem.id)) {
      remindersToInsert.push(rem);
      added += 1;
    } else {
      skipped += 1;
    }
  }

  const claimsToUpsert: WarrantyClaim[] = [];
  for (const claim of backup.warrantyClaims) {
    if (!existingClaims.has(claim.id)) {
      claimsToUpsert.push(claim);
      added += 1;
    } else if (isIncomingNewer(claim.updatedAt, existingClaims.get(claim.id))) {
      claimsToUpsert.push(claim);
      updated += 1;
    } else {
      skipped += 1;
    }
  }

  return {
    assetsToInsert,
    assetsToUpdate,
    remindersToInsert,
    claimsToUpsert,
    summary: { added, updated, skipped },
  };
}
