import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { getDb } from '../db/client';
import { assetRepository } from '../db/assets';
import { reminderRepository } from '../db/reminders';
import { warrantyClaimRepository } from '../db/claims';
import { SETTINGS_KEYS, settingsRepository } from '../db/settings';
import { resolveImportedDisplayName } from '../logic/profile';
import { useSettingsStore } from '../store/settingsStore';
import { APP_CONFIG } from '../constants/config';
import {
  getPermanentBaseDirectory,
  saveBase64ToPrivateStorage,
  deleteFileFromPrivateStorage,
  resolveDocumentUri,
} from './documents';
import {
  cancelReminderNotifications,
  scheduleReminderNotifications,
} from './notifications';
import { encryptFieldAtRest } from './security';
import {
  assertSafeZipEntries,
  BackupImportMode,
  BackupValidationError,
  isReminderPastDue,
  MAX_BACKUP_ZIP_BYTES,
  MAX_ZIP_ENTRY_BYTES,
  MergeSummary,
  NormalizedBackup,
  parseAndValidateBackupPayload,
  planMergeDecisions,
  rewriteBackupPath,
  validateReferencedFilesInZip,
} from '../logic/backup';
import {
  BackupCryptoError,
  decryptBackupBytes,
  isEncryptedBackupBytes,
} from '../logic/backupCrypto';
import type { Asset, Reminder, WarrantyClaim } from '../types/models';

export interface PreparedBackupImport {
  zipUri: string;
  fileName: string;
  encrypted: boolean;
  decryptedZipBytes?: Uint8Array;
  backup: NormalizedBackup;
  entriesToExtract: Map<string, 'documents' | 'media'>;
  docEntryByDocId: Map<string, string>;
}

export interface ImportProgress {
  phase: 'extracting' | 'database' | 'notifications';
  current: number;
  total: number;
}

export interface ImportExecutionResult {
  mode: BackupImportMode;
  summary: MergeSummary;
  totalAssets: number;
  totalDocuments: number;
  totalReminders: number;
  notificationsScheduled: number;
  safetyBackupAvailable: boolean;
}

let sessionSafetyBackupUri: string | null = null;

export function hasSessionSafetyBackup(): boolean {
  return Boolean(sessionSafetyBackupUri);
}

function getSafetyBackupDir(): string {
  return `${getPermanentBaseDirectory()}safety-backup/`;
}

function getExtFromPath(path: string, fallback: string = 'bin'): string {
  const clean = path.split('?')[0];
  const last = clean.split('/').pop() || '';
  if (last.includes('.')) {
    return last.split('.').pop()?.toLowerCase() || fallback;
  }
  return fallback;
}

/**
 * Cleans up a temporary zip file in cacheDirectory (never touches permanent storage).
 */
export async function cleanupTempCacheZip(zipUri?: string | null): Promise<void> {
  if (!zipUri) return;
  try {
    if (FileSystem.cacheDirectory && zipUri.startsWith(FileSystem.cacheDirectory)) {
      await FileSystem.deleteAsync(zipUri, { idempotent: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

async function readRawBytesFromUri(uri: string): Promise<Uint8Array> {
  try {
    const file = new File(uri);
    return await file.bytes();
  } catch (modernErr) {
    try {
      const response = await fetch(uri);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      return new Uint8Array(buffer);
    } catch (fetchErr) {
      try {
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (typeof Buffer !== 'undefined') {
          return new Uint8Array(Buffer.from(base64, 'base64'));
        }
        const binary = atob(base64);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          out[i] = binary.charCodeAt(i);
        }
        return out;
      } catch (legacyErr) {
        console.warn('readRawBytesFromUri failed:', { modernErr, fetchErr, legacyErr });
        throw new BackupValidationError(
          'INVALID_ZIP',
          'This file is corrupted or not a valid .zip archive.'
        );
      }
    }
  }
}

async function checkFileSizeLimit(uri: string, reportedSize?: number): Promise<void> {
  let fileSize = reportedSize;
  try {
    const info = await FileSystem.getInfoAsync(uri, { size: true } as any);
    if (info.exists && typeof (info as any).size === 'number') {
      fileSize = (info as any).size;
    }
  } catch {
    // Ignore getInfoAsync errors on content:// URIs
  }

  if (typeof fileSize === 'number' && fileSize > MAX_BACKUP_ZIP_BYTES) {
    throw new BackupValidationError(
      'FILE_TOO_LARGE',
      'Backup file exceeds the 120 MB limit for safe on-device import.'
    );
  }
}

/**
 * Checks whether a picked backup file is an encrypted `.avbackup` container.
 */
export async function detectEncryptedBackup(
  uri: string,
  fileName: string = 'backup.zip',
  reportedSize?: number
): Promise<boolean> {
  await checkFileSizeLimit(uri, reportedSize);
  const rawBytes = await readRawBytesFromUri(uri);
  if (rawBytes.length > MAX_BACKUP_ZIP_BYTES) {
    throw new BackupValidationError(
      'FILE_TOO_LARGE',
      'Backup file exceeds the 120 MB limit for safe on-device import.'
    );
  }
  return isEncryptedBackupBytes(rawBytes) || fileName.toLowerCase().endsWith('.avbackup');
}

/**
 * Inspects and validates a `.avbackup` or `.zip` backup BEFORE making any changes.
 */
export async function inspectBackupZip(
  zipUri: string,
  fileName: string = 'backup.zip',
  reportedSize?: number,
  passphrase?: string,
  onDecryptProgress?: (currentChunk: number, totalChunks: number) => void
): Promise<PreparedBackupImport> {
  await checkFileSizeLimit(zipUri, reportedSize);
  const rawBytes = await readRawBytesFromUri(zipUri);
  if (rawBytes.length > MAX_BACKUP_ZIP_BYTES) {
    throw new BackupValidationError(
      'FILE_TOO_LARGE',
      'Backup file exceeds the 120 MB limit for safe on-device import.'
    );
  }

  let zipBytes = rawBytes;
  let encrypted = false;

  if (isEncryptedBackupBytes(rawBytes)) {
    encrypted = true;
    if (!passphrase) {
      throw new BackupCryptoError(
        'WRONG_PASSPHRASE_OR_CORRUPTED',
        'Wrong passphrase or file is corrupted.'
      );
    }
    zipBytes = await decryptBackupBytes(rawBytes, passphrase, onDecryptProgress);
  } else if (fileName.toLowerCase().endsWith('.avbackup')) {
    throw new BackupCryptoError(
      'WRONG_PASSPHRASE_OR_CORRUPTED',
      'Wrong passphrase or file is corrupted.'
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBytes);
  } catch {
    if (encrypted) {
      throw new BackupCryptoError(
        'WRONG_PASSPHRASE_OR_CORRUPTED',
        'Wrong passphrase or file is corrupted.'
      );
    }
    throw new BackupValidationError(
      'INVALID_ZIP',
      'This file is corrupted or not a valid .zip archive.'
    );
  }

  const allEntryNames = Object.keys(zip.files);
  assertSafeZipEntries(allEntryNames);

  const manifestEntry = zip.file('assetvault-backup.json');
  if (!manifestEntry) {
    throw new BackupValidationError(
      'NOT_ASSETVAULT_BACKUP',
      'This zip does not contain an AssetVault backup (assetvault-backup.json missing).'
    );
  }

  const manifestText = await manifestEntry.async('string');
  const backup = parseAndValidateBackupPayload(manifestText);

  const availableEntries = new Set(
    allEntryNames.filter((name) => !zip.files[name].dir)
  );
  const { entriesToExtract, docEntryByDocId } = validateReferencedFilesInZip(
    backup,
    availableEntries
  );

  return {
    zipUri,
    fileName,
    encrypted,
    decryptedZipBytes: encrypted ? zipBytes : undefined,
    backup,
    entriesToExtract,
    docEntryByDocId,
  };
}

/**
 * Verifies a backup file (decrypting if needed and checking manifest + referenced files)
 * WITHOUT modifying the database or storage.
 */
export async function verifyBackupFile(
  zipUri: string,
  fileName: string,
  reportedSize?: number,
  passphrase?: string,
  onDecryptProgress?: (currentChunk: number, totalChunks: number) => void
): Promise<PreparedBackupImport> {
  try {
    const prepared = await inspectBackupZip(
      zipUri,
      fileName,
      reportedSize,
      passphrase,
      onDecryptProgress
    );
    prepared.decryptedZipBytes = undefined;
    return prepared;
  } finally {
    await cleanupTempCacheZip(zipUri);
  }
}

/**
 * Creates a safety copy of the current database & files inside private `safety-backup/`
 * before a REPLACE import, enabling single-session Undo.
 */
async function createSafetyBackup(): Promise<string | null> {
  const baseDir = getPermanentBaseDirectory();
  if (!baseDir) return null;

  const assets = await assetRepository.getAll();
  const reminders = await reminderRepository.getAll();
  const allClaims: WarrantyClaim[] = [];
  for (const a of assets) {
    const claims = await warrantyClaimRepository.getForAsset(a.id);
    allClaims.push(...claims);
  }

  const zip = new JSZip();
  const addFileSafe = async (storedPath: string, zipPath: string) => {
    try {
      const resolved = resolveDocumentUri(storedPath);
      if (!resolved) return false;
      const info = await FileSystem.getInfoAsync(resolved);
      if (!info.exists) return false;
      const b64 = await FileSystem.readAsStringAsync(resolved, {
        encoding: FileSystem.EncodingType.Base64,
      });
      zip.file(zipPath, b64, { base64: true });
      return true;
    } catch {
      return false;
    }
  };

  const exportedAssets = [];
  for (const asset of assets) {
    const docs = [];
    for (const doc of asset.documents || []) {
      const ext = getExtFromPath(doc.fileUri, 'bin');
      const zp = `documents/${doc.id}.${ext}`;
      const ok = await addFileSafe(doc.fileUri, zp);
      docs.push({ ...doc, fileUri: ok ? zp : doc.fileUri });
    }
    const photos: string[] = [];
    for (let i = 0; i < (asset.photos || []).length; i++) {
      const ext = getExtFromPath(asset.photos[i], 'jpg');
      const zp = `media/photo_${asset.id}_${i}.${ext}`;
      const ok = await addFileSafe(asset.photos[i], zp);
      photos.push(ok ? zp : asset.photos[i]);
    }
    const serviceHistory = [];
    for (const entry of asset.serviceHistory || []) {
      const beforePhotos: string[] = [];
      for (let i = 0; i < (entry.beforePhotos || []).length; i++) {
        const ext = getExtFromPath(entry.beforePhotos![i], 'jpg');
        const zp = `media/svc_${entry.id}_before_${i}.${ext}`;
        const ok = await addFileSafe(entry.beforePhotos![i], zp);
        beforePhotos.push(ok ? zp : entry.beforePhotos![i]);
      }
      const afterPhotos: string[] = [];
      for (let i = 0; i < (entry.afterPhotos || []).length; i++) {
        const ext = getExtFromPath(entry.afterPhotos![i], 'jpg');
        const zp = `media/svc_${entry.id}_after_${i}.${ext}`;
        const ok = await addFileSafe(entry.afterPhotos![i], zp);
        afterPhotos.push(ok ? zp : entry.afterPhotos![i]);
      }
      serviceHistory.push({ ...entry, beforePhotos, afterPhotos });
    }
    exportedAssets.push({ ...asset, photos, documents: docs, serviceHistory });
  }

  const exportedClaims = [];
  for (const claim of allClaims) {
    const mediaUris: string[] = [];
    for (let i = 0; i < (claim.mediaUris || []).length; i++) {
      const ext = getExtFromPath(claim.mediaUris[i], 'jpg');
      const zp = `media/claim_${claim.id}_${i}.${ext}`;
      const ok = await addFileSafe(claim.mediaUris[i], zp);
      mediaUris.push(ok ? zp : claim.mediaUris[i]);
    }
    let packetUri = claim.packetUri;
    if (packetUri) {
      const ext = getExtFromPath(packetUri, 'pdf');
      const zp = `media/packet_${claim.id}.${ext}`;
      const ok = await addFileSafe(packetUri, zp);
      if (ok) packetUri = zp;
    }
    exportedClaims.push({ ...claim, mediaUris, packetUri });
  }

  const safetyDisplayName = await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME);
  zip.file(
    'assetvault-backup.json',
    JSON.stringify({
      appName: APP_CONFIG.appName,
      app: APP_CONFIG.appName,
      schemaVersion: 2,
      version: 2,
      appVersion: APP_CONFIG.version,
      exportedAt: new Date().toISOString(),
      ...(safetyDisplayName ? { displayName: safetyDisplayName } : {}),
      assets: exportedAssets,
      reminders,
      warrantyClaims: exportedClaims,
    })
  );

  const safetyDir = getSafetyBackupDir();
  const dirInfo = await FileSystem.getInfoAsync(safetyDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(safetyDir, { intermediates: true });
  }

  const safetyUri = `${safetyDir}safety-backup.zip`;
  const zipBase64 = await zip.generateAsync({ type: 'base64' });
  await FileSystem.writeAsStringAsync(safetyUri, zipBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  sessionSafetyBackupUri = safetyUri;
  return safetyUri;
}

async function upsertAssetRow(asset: Asset): Promise<void> {
  const db = getDb();
  await db.runAsync(
    `INSERT INTO assets (
      id, name, category, brand, modelNumber, serialNumber, imeiNumber,
      purchaseDate, purchasePrice, seller, invoiceNumber, location,
      warrantyProvider, warrantyStartDate, warrantyEndDate, warrantyDurationMonths,
      coverageDetails, exclusions, customerCareNumber, claimInstructions,
      registrationNumber, chassisNumber, engineNumber, fuelType,
      insuranceProvider, insurancePolicyNumber, insuranceExpiry, pucExpiry,
      registrationExpiry, odometerReadings,
      notes, photos, createdAt, updatedAt
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,
      category=excluded.category,
      brand=excluded.brand,
      modelNumber=excluded.modelNumber,
      serialNumber=excluded.serialNumber,
      imeiNumber=excluded.imeiNumber,
      purchaseDate=excluded.purchaseDate,
      purchasePrice=excluded.purchasePrice,
      seller=excluded.seller,
      invoiceNumber=excluded.invoiceNumber,
      location=excluded.location,
      warrantyProvider=excluded.warrantyProvider,
      warrantyStartDate=excluded.warrantyStartDate,
      warrantyEndDate=excluded.warrantyEndDate,
      warrantyDurationMonths=excluded.warrantyDurationMonths,
      coverageDetails=excluded.coverageDetails,
      exclusions=excluded.exclusions,
      customerCareNumber=excluded.customerCareNumber,
      claimInstructions=excluded.claimInstructions,
      registrationNumber=excluded.registrationNumber,
      chassisNumber=excluded.chassisNumber,
      engineNumber=excluded.engineNumber,
      fuelType=excluded.fuelType,
      insuranceProvider=excluded.insuranceProvider,
      insurancePolicyNumber=excluded.insurancePolicyNumber,
      insuranceExpiry=excluded.insuranceExpiry,
      pucExpiry=excluded.pucExpiry,
      registrationExpiry=excluded.registrationExpiry,
      odometerReadings=excluded.odometerReadings,
      notes=excluded.notes,
      photos=excluded.photos,
      updatedAt=excluded.updatedAt`,
    [
      asset.id,
      asset.name,
      asset.category,
      asset.brand ?? null,
      asset.modelNumber ?? null,
      asset.serialNumber ?? null,
      asset.imeiNumber ?? null,
      asset.purchaseDate ?? null,
      asset.purchasePrice ?? null,
      asset.seller ?? null,
      asset.invoiceNumber ?? null,
      asset.location ?? null,
      asset.warrantyProvider ?? null,
      asset.warrantyStartDate ?? null,
      asset.warrantyEndDate ?? null,
      asset.warrantyDurationMonths ?? null,
      asset.coverageDetails ?? null,
      asset.exclusions ?? null,
      asset.customerCareNumber ?? null,
      asset.claimInstructions ?? null,
      asset.registrationNumber ?? null,
      asset.chassisNumber ?? null,
      asset.engineNumber ?? null,
      asset.fuelType ?? null,
      asset.insuranceProvider ?? null,
      asset.insurancePolicyNumber ?? null,
      asset.insuranceExpiry ?? null,
      asset.pucExpiry ?? null,
      asset.registrationExpiry ?? null,
      JSON.stringify(asset.odometerReadings || []),
      asset.notes ?? null,
      JSON.stringify(asset.photos || []),
      asset.createdAt,
      asset.updatedAt,
    ]
  );
}

async function insertAssetChildren(asset: Asset, replaceExistingChildren: boolean): Promise<void> {
  const db = getDb();
  if (replaceExistingChildren) {
    await db.runAsync('DELETE FROM asset_documents WHERE assetId = ?', [asset.id]);
    await db.runAsync('DELETE FROM maintenance_tasks WHERE assetId = ?', [asset.id]);
    await db.runAsync('DELETE FROM service_history WHERE assetId = ?', [asset.id]);
  }

  for (const doc of asset.documents || []) {
    const encText = await encryptFieldAtRest(doc.extractedText);
    await db.runAsync(
      `INSERT INTO asset_documents (id, assetId, title, type, fileUri, extractedText, mimeType, addedAt)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         title=excluded.title, type=excluded.type, fileUri=excluded.fileUri,
         extractedText=excluded.extractedText, mimeType=excluded.mimeType`,
      [
        doc.id,
        asset.id,
        doc.title ?? null,
        doc.type,
        doc.fileUri,
        encText ?? null,
        doc.mimeType ?? null,
        doc.addedAt,
      ]
    );
  }

  for (const task of asset.maintenanceTasks || []) {
    await db.runAsync(
      `INSERT INTO maintenance_tasks (id, assetId, title, frequencyMonths, lastDoneDate, nextDueDate, isSuggestion, reminderId)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         title=excluded.title, frequencyMonths=excluded.frequencyMonths,
         lastDoneDate=excluded.lastDoneDate, nextDueDate=excluded.nextDueDate,
         isSuggestion=excluded.isSuggestion, reminderId=excluded.reminderId`,
      [
        task.id,
        asset.id,
        task.title,
        task.frequencyMonths,
        task.lastDoneDate ?? null,
        task.nextDueDate,
        task.isSuggestion ? 1 : 0,
        task.reminderId ?? null,
      ]
    );
  }

  for (const entry of asset.serviceHistory || []) {
    await db.runAsync(
      `INSERT INTO service_history (id, assetId, taskId, date, serviceProvider, technicianName, cost, workPerformed, partsReplaced, invoiceDocumentId, beforePhotos, afterPhotos)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         taskId=excluded.taskId, date=excluded.date, serviceProvider=excluded.serviceProvider,
         technicianName=excluded.technicianName, cost=excluded.cost,
         workPerformed=excluded.workPerformed, partsReplaced=excluded.partsReplaced,
         invoiceDocumentId=excluded.invoiceDocumentId,
         beforePhotos=excluded.beforePhotos, afterPhotos=excluded.afterPhotos`,
      [
        entry.id,
        asset.id,
        entry.taskId ?? null,
        entry.date,
        entry.serviceProvider,
        entry.technicianName ?? null,
        entry.cost,
        entry.workPerformed,
        entry.partsReplaced ?? null,
        entry.invoiceDocumentId ?? null,
        JSON.stringify(entry.beforePhotos || []),
        JSON.stringify(entry.afterPhotos || []),
      ]
    );
  }
}

async function upsertReminderRow(rem: Reminder): Promise<void> {
  const db = getDb();
  await db.runAsync(
    `INSERT INTO reminders (id, assetId, title, type, dueDate, alertOffsetsDays, repeatFrequency, status, snoozedUntil, notificationTime)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       assetId=excluded.assetId, title=excluded.title, type=excluded.type,
       dueDate=excluded.dueDate, alertOffsetsDays=excluded.alertOffsetsDays,
       repeatFrequency=excluded.repeatFrequency, status=excluded.status,
       snoozedUntil=excluded.snoozedUntil, notificationTime=excluded.notificationTime`,
    [
      rem.id,
      rem.assetId,
      rem.title,
      rem.type,
      rem.dueDate,
      JSON.stringify(rem.alertOffsetsDays || [60, 30, 14, 3]),
      rem.repeatFrequency ?? null,
      rem.status,
      rem.snoozedUntil ?? null,
      rem.notificationTime || '09:00',
    ]
  );
}

async function upsertClaimRow(claim: WarrantyClaim): Promise<void> {
  const db = getDb();
  await db.runAsync(
    `INSERT INTO warranty_claims (id, assetId, status, issueDescription, mediaUris, packetUri, notes, createdAt, updatedAt)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       status=excluded.status, issueDescription=excluded.issueDescription,
       mediaUris=excluded.mediaUris, packetUri=excluded.packetUri,
       notes=excluded.notes, updatedAt=excluded.updatedAt`,
    [
      claim.id,
      claim.assetId,
      claim.status,
      claim.issueDescription,
      JSON.stringify(claim.mediaUris || []),
      claim.packetUri ?? null,
      claim.notes ?? null,
      claim.createdAt,
      claim.updatedAt,
    ]
  );
}

/**
 * Executes a validated backup import in MERGE or REPLACE mode inside a single atomic DB transaction.
 */
export async function executeBackupImport(
  prepared: PreparedBackupImport,
  mode: BackupImportMode,
  options?: {
    onProgress?: (p: ImportProgress) => void;
    isCancelled?: () => boolean;
    skipSafetyBackup?: boolean;
  }
): Promise<ImportExecutionResult> {
  const onProgress = options?.onProgress;
  const isCancelled = options?.isCancelled ?? (() => false);
  const newlyExtractedPaths: string[] = [];

  try {
    if (mode === 'replace' && !options?.skipSafetyBackup) {
      await createSafetyBackup();
    }

    if (isCancelled()) {
      throw new Error('IMPORT_CANCELLED');
    }

    // Load zip to extract files one at a time
    const zipBytes = prepared.decryptedZipBytes ?? (await readRawBytesFromUri(prepared.zipUri));
    const zip = await JSZip.loadAsync(zipBytes);

    const totalEntries = prepared.entriesToExtract.size;
    const rewrittenPathMap = new Map<string, string>();
    let extractedCount = 0;

    for (const [zipEntryPath, folder] of prepared.entriesToExtract.entries()) {
      if (isCancelled()) {
        throw new Error('IMPORT_CANCELLED');
      }
      const entry = zip.file(zipEntryPath);
      if (!entry) {
        throw new BackupValidationError(
          'MISSING_DOCUMENTS',
          `Missing referenced file: ${zipEntryPath}`
        );
      }

      const entryBase64 = await entry.async('base64');
      // Estimate decoded byte length from base64
      const approxBytes = Math.floor((entryBase64.length * 3) / 4);
      if (approxBytes > MAX_ZIP_ENTRY_BYTES) {
        throw new BackupValidationError(
          'FILE_TOO_LARGE',
          `Embedded file ${zipEntryPath} exceeds maximum entry size.`
        );
      }

      const ext = getExtFromPath(zipEntryPath, 'bin');
      const newRelativePath = await saveBase64ToPrivateStorage(entryBase64, folder, ext);
      newlyExtractedPaths.push(newRelativePath);
      rewrittenPathMap.set(zipEntryPath, newRelativePath);

      extractedCount += 1;
      onProgress?.({ phase: 'extracting', current: extractedCount, total: Math.max(totalEntries, 1) });
    }

    if (isCancelled()) {
      throw new Error('IMPORT_CANCELLED');
    }

    // Rewrite all stored paths on cloned records
    const rewrittenAssets: Asset[] = prepared.backup.assets.map((asset) => ({
      ...asset,
      photos: (asset.photos || []).map(
        (p) => rewriteBackupPath(p, rewrittenPathMap) || p
      ),
      documents: (asset.documents || []).map((doc) => {
        const entryKey = prepared.docEntryByDocId.get(doc.id);
        return {
          ...doc,
          fileUri: rewriteBackupPath(doc.fileUri, rewrittenPathMap, entryKey) || doc.fileUri,
        };
      }),
      serviceHistory: (asset.serviceHistory || []).map((sh) => ({
        ...sh,
        beforePhotos: (sh.beforePhotos || []).map(
          (p) => rewriteBackupPath(p, rewrittenPathMap) || p
        ),
        afterPhotos: (sh.afterPhotos || []).map(
          (p) => rewriteBackupPath(p, rewrittenPathMap) || p
        ),
      })),
    }));

    const rewrittenClaims: WarrantyClaim[] = prepared.backup.warrantyClaims.map((claim) => ({
      ...claim,
      mediaUris: (claim.mediaUris || []).map(
        (u) => rewriteBackupPath(u, rewrittenPathMap) || u
      ),
      packetUri: rewriteBackupPath(claim.packetUri, rewrittenPathMap),
    }));

    const rewrittenBackup = {
      ...prepared.backup,
      assets: rewrittenAssets,
      warrantyClaims: rewrittenClaims,
    };

    onProgress?.({ phase: 'database', current: 0, total: 1 });

    const db = getDb();
    let summary: MergeSummary = {
      added: rewrittenBackup.assets.length + rewrittenBackup.reminders.length + rewrittenBackup.warrantyClaims.length,
      updated: 0,
      skipped: 0,
    };
    let oldFilesToDeleteAfterReplace: string[] = [];
    let remindersToReschedule: Reminder[] = [];

    if (mode === 'replace') {
      const existingAssets = await assetRepository.getAll();
      for (const a of existingAssets) {
        for (const d of a.documents || []) oldFilesToDeleteAfterReplace.push(d.fileUri);
        for (const p of a.photos || []) oldFilesToDeleteAfterReplace.push(p);
        for (const s of a.serviceHistory || []) {
          for (const bp of s.beforePhotos || []) oldFilesToDeleteAfterReplace.push(bp);
          for (const ap of s.afterPhotos || []) oldFilesToDeleteAfterReplace.push(ap);
        }
        const claims = await warrantyClaimRepository.getForAsset(a.id);
        for (const c of claims) {
          for (const m of c.mediaUris || []) oldFilesToDeleteAfterReplace.push(m);
          if (c.packetUri) oldFilesToDeleteAfterReplace.push(c.packetUri);
        }
      }

      const oldReminders = await reminderRepository.getAll();

      await db.withTransaction(async () => {
        // Deliberate delete in child-to-parent order
        await db.execAsync('DELETE FROM warranty_claims;');
        await db.execAsync('DELETE FROM reminders;');
        await db.execAsync('DELETE FROM service_history;');
        await db.execAsync('DELETE FROM maintenance_tasks;');
        await db.execAsync('DELETE FROM asset_documents;');
        await db.execAsync('DELETE FROM assets;');

        // Insert parents before children
        for (const asset of rewrittenBackup.assets) {
          await upsertAssetRow(asset);
          await insertAssetChildren(asset, false);
        }
        for (const rem of rewrittenBackup.reminders) {
          await upsertReminderRow(rem);
        }
        for (const claim of rewrittenBackup.warrantyClaims) {
          await upsertClaimRow(claim);
        }
      });

      // Cancel old reminders' notifications and schedule upcoming imported ones
      for (const oldRem of oldReminders) {
        await cancelReminderNotifications(oldRem.id);
      }
      remindersToReschedule = rewrittenBackup.reminders;
    } else {
      // MERGE mode
      const existingAssets = await assetRepository.getAll();
      const existingAssetMap = new Map(existingAssets.map((a) => [a.id, a.updatedAt]));
      const existingReminders = await reminderRepository.getAll();
      const existingReminderIds = new Set(existingReminders.map((r) => r.id));

      const existingClaimsMap = new Map<string, string>();
      for (const a of existingAssets) {
        const claims = await warrantyClaimRepository.getForAsset(a.id);
        for (const c of claims) existingClaimsMap.set(c.id, c.updatedAt);
      }

      const plan = planMergeDecisions(
        rewrittenBackup,
        existingAssetMap,
        existingReminderIds,
        existingClaimsMap
      );
      summary = plan.summary;

      await db.withTransaction(async () => {
        for (const asset of plan.assetsToInsert) {
          await upsertAssetRow(asset);
          await insertAssetChildren(asset, false);
        }
        for (const asset of plan.assetsToUpdate) {
          await upsertAssetRow(asset);
          await insertAssetChildren(asset, true);
        }
        for (const rem of plan.remindersToInsert) {
          await upsertReminderRow(rem);
        }
        for (const claim of plan.claimsToUpsert) {
          await upsertClaimRow(claim);
        }
      });

      remindersToReschedule = plan.remindersToInsert;
    }

    onProgress?.({ phase: 'database', current: 1, total: 1 });

    // Delete replaced files only after DB transaction succeeded
    for (const oldUri of oldFilesToDeleteAfterReplace) {
      await deleteFileFromPrivateStorage(oldUri);
    }

    // Rebuild local notifications for upcoming reminders only
    onProgress?.({
      phase: 'notifications',
      current: 0,
      total: Math.max(remindersToReschedule.length, 1),
    });

    const assetNameMap = new Map(rewrittenBackup.assets.map((a) => [a.id, a.name]));
    let notificationsScheduled = 0;
    for (let i = 0; i < remindersToReschedule.length; i++) {
      const rem = remindersToReschedule[i];
      await cancelReminderNotifications(rem.id);
      if (rem.status === 'upcoming' && !isReminderPastDue(rem.dueDate)) {
        await scheduleReminderNotifications(rem, assetNameMap.get(rem.assetId));
        notificationsScheduled += 1;
      }
      onProgress?.({
        phase: 'notifications',
        current: i + 1,
        total: Math.max(remindersToReschedule.length, 1),
      });
    }

    // Restore display name only if the device currently has no name set
    const currentName = await settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME);
    const restoredName = resolveImportedDisplayName(currentName, rewrittenBackup.displayName);
    if (restoredName) {
      await useSettingsStore.getState().setDisplayName(restoredName);
    }

    return {
      mode,
      summary,
      totalAssets: rewrittenBackup.counts.assets,
      totalDocuments: rewrittenBackup.counts.documents,
      totalReminders: rewrittenBackup.counts.reminders,
      notificationsScheduled,
      safetyBackupAvailable: Boolean(sessionSafetyBackupUri),
    };
  } catch (err) {
    // Rollback extracted files if import failed or was cancelled
    for (const extracted of newlyExtractedPaths) {
      await deleteFileFromPrivateStorage(extracted);
    }
    throw err;
  } finally {
    prepared.decryptedZipBytes = undefined;
    await cleanupTempCacheZip(prepared.zipUri);
  }
}

/**
 * Restores the pre-REPLACE safety backup created during the current session.
 */
export async function undoLastReplaceImport(
  onProgress?: (p: ImportProgress) => void
): Promise<ImportExecutionResult> {
  if (!sessionSafetyBackupUri) {
    throw new Error('NO_SAFETY_BACKUP');
  }
  const prepared = await inspectBackupZip(sessionSafetyBackupUri, 'safety-backup.zip');
  const result = await executeBackupImport(prepared, 'replace', {
    onProgress,
    skipSafetyBackup: true,
  });
  sessionSafetyBackupUri = null;
  return result;
}
