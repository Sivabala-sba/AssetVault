import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { format } from 'date-fns';
import { assetRepository } from '../db/assets';
import { reminderRepository } from '../db/reminders';
import { warrantyClaimRepository } from '../db/claims';
import { APP_CONFIG } from '../constants/config';
import {
  getDocumentsDirectory,
  getMediaDirectory,
  shareDocument,
  resolveDocumentUri,
} from './documents';
import { clearAllSecurityKeys } from './security';

export interface ExportResult {
  zipUri: string;
  skippedCount: number;
}

function getSafeExtension(uri: string, fallback: string = 'bin'): string {
  const clean = uri.split('?')[0];
  const lastSegment = clean.split('/').pop() || '';
  if (lastSegment.includes('.')) {
    const ext = lastSegment.split('.').pop()?.replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (ext) return ext;
  }
  return fallback;
}

async function tryAddFileToZip(
  zip: JSZip,
  sourceStoredPath: string,
  zipRelativePath: string
): Promise<boolean> {
  try {
    const resolvedUri = resolveDocumentUri(sourceStoredPath);
    if (!resolvedUri) return false;
    const info = await FileSystem.getInfoAsync(resolvedUri);
    if (!info.exists) return false;
    const base64 = await FileSystem.readAsStringAsync(resolvedUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    zip.file(zipRelativePath, base64, { base64: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Exports all user records (JSON) and attached documents/media into a single .zip archive,
 * opens the system share sheet, and deletes the temporary export .zip afterwards.
 */
export async function exportAllDataAsZip(): Promise<ExportResult> {
  const assets = await assetRepository.getAll();
  const reminders = await reminderRepository.getAll();

  const allClaims = [];
  for (const a of assets) {
    const claims = await warrantyClaimRepository.getForAsset(a.id);
    allClaims.push(...claims);
  }

  const zip = new JSZip();
  let skippedCount = 0;

  let totalDocs = 0;
  let totalServiceHistory = 0;

  const exportedAssets = [];
  for (const asset of assets) {
    // 1. Asset documents -> documents/
    const exportedDocs = [];
    for (const doc of asset.documents || []) {
      totalDocs += 1;
      const ext = getSafeExtension(doc.fileUri, 'bin');
      const zipPath = `documents/${doc.id}.${ext}`;
      const ok = await tryAddFileToZip(zip, doc.fileUri, zipPath);
      if (!ok) skippedCount += 1;
      exportedDocs.push({
        ...doc,
        fileUri: ok ? zipPath : doc.fileUri,
      });
    }

    // 2. Asset photos -> media/
    const exportedPhotos: string[] = [];
    for (let i = 0; i < (asset.photos || []).length; i++) {
      const photoUri = asset.photos[i];
      const ext = getSafeExtension(photoUri, 'jpg');
      const zipPath = `media/photo_${asset.id}_${i}.${ext}`;
      const ok = await tryAddFileToZip(zip, photoUri, zipPath);
      if (!ok) skippedCount += 1;
      exportedPhotos.push(ok ? zipPath : photoUri);
    }

    // 3. Service history beforePhotos / afterPhotos -> media/
    const exportedServiceHistory = [];
    for (const entry of asset.serviceHistory || []) {
      totalServiceHistory += 1;
      const beforePhotos: string[] = [];
      for (let i = 0; i < (entry.beforePhotos || []).length; i++) {
        const uri = entry.beforePhotos![i];
        const ext = getSafeExtension(uri, 'jpg');
        const zipPath = `media/svc_${entry.id}_before_${i}.${ext}`;
        const ok = await tryAddFileToZip(zip, uri, zipPath);
        if (!ok) skippedCount += 1;
        beforePhotos.push(ok ? zipPath : uri);
      }

      const afterPhotos: string[] = [];
      for (let i = 0; i < (entry.afterPhotos || []).length; i++) {
        const uri = entry.afterPhotos![i];
        const ext = getSafeExtension(uri, 'jpg');
        const zipPath = `media/svc_${entry.id}_after_${i}.${ext}`;
        const ok = await tryAddFileToZip(zip, uri, zipPath);
        if (!ok) skippedCount += 1;
        afterPhotos.push(ok ? zipPath : uri);
      }

      exportedServiceHistory.push({
        ...entry,
        beforePhotos,
        afterPhotos,
      });
    }

    exportedAssets.push({
      ...asset,
      photos: exportedPhotos,
      documents: exportedDocs,
      serviceHistory: exportedServiceHistory,
    });
  }

  // 4. Warranty claims mediaUris & packetUri -> media/
  const exportedClaims = [];
  for (const claim of allClaims) {
    const mediaUris: string[] = [];
    for (let i = 0; i < (claim.mediaUris || []).length; i++) {
      const uri = claim.mediaUris[i];
      const ext = getSafeExtension(uri, 'jpg');
      const zipPath = `media/claim_${claim.id}_${i}.${ext}`;
      const ok = await tryAddFileToZip(zip, uri, zipPath);
      if (!ok) skippedCount += 1;
      mediaUris.push(ok ? zipPath : uri);
    }

    let packetUri = claim.packetUri;
    if (claim.packetUri) {
      const ext = getSafeExtension(claim.packetUri, 'pdf');
      const zipPath = `media/packet_${claim.id}.${ext}`;
      const ok = await tryAddFileToZip(zip, claim.packetUri, zipPath);
      if (!ok) skippedCount += 1;
      else packetUri = zipPath;
    }

    exportedClaims.push({
      ...claim,
      mediaUris,
      packetUri,
    });
  }

  const backupPayload = {
    appName: APP_CONFIG.appName,
    app: APP_CONFIG.appName,
    schemaVersion: 2,
    version: 2,
    appVersion: APP_CONFIG.version,
    exportedAt: new Date().toISOString(),
    counts: {
      assets: exportedAssets.length,
      documents: totalDocs,
      reminders: reminders.length,
      serviceHistory: totalServiceHistory,
      claims: exportedClaims.length,
    },
    assets: exportedAssets,
    reminders,
    warrantyClaims: exportedClaims,
  };

  zip.file('assetvault-backup.json', JSON.stringify(backupPayload, null, 2));

  const dateTag = format(new Date(), 'yyyy-MM-dd');
  const exportDir = FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
  const zipUri = `${exportDir}AssetVault-Export-${dateTag}.zip`;

  // Clean up any older temporary export zips from previous shares
  if (FileSystem.cacheDirectory) {
    try {
      const entries = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
      for (const name of entries) {
        if (name.startsWith('AssetVault-Export-') && name.endsWith('.zip')) {
          await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${name}`, {
            idempotent: true,
          }).catch(() => {});
        }
      }
    } catch {}
  }

  try {
    const zipBytes = await zip.generateAsync({ type: 'uint8array' });
    const outFile = new File(zipUri);
    await outFile.write(zipBytes);
  } catch {
    const zipBase64 = await zip.generateAsync({ type: 'base64' });
    await FileSystem.writeAsStringAsync(zipUri, zipBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  }

  await shareDocument(zipUri, `AssetVault Export (${dateTag})`);

  return { zipUri, skippedCount };
}

/**
 * Permanently deletes all user data: SQLite tables, private document & media files,
 * and security keys/PIN.
 */
export async function deleteAllUserData(): Promise<void> {
  await assetRepository.deleteAll();

  for (const dir of [getDocumentsDirectory(), getMediaDirectory()]) {
    try {
      const info = await FileSystem.getInfoAsync(dir);
      if (info.exists) {
        await FileSystem.deleteAsync(dir, { idempotent: true });
      }
    } catch (e) {
      console.warn('Failed to clear private storage directory:', e);
    }
  }

  await clearAllSecurityKeys();
}
