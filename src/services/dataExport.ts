import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { format } from 'date-fns';
import { assetRepository } from '../db/assets';
import { reminderRepository } from '../db/reminders';
import { warrantyClaimRepository } from '../db/claims';
import { getDocumentsDirectory, shareDocument, resolveDocumentUri } from './documents';
import { clearAllSecurityKeys } from './security';

/**
 * Exports all user records (JSON) and attached documents into a single .zip archive
 * and opens the system share sheet.
 */
export async function exportAllDataAsZip(): Promise<string> {
  const assets = await assetRepository.getAll();
  const reminders = await reminderRepository.getAll();

  const allClaims = [];
  for (const a of assets) {
    const claims = await warrantyClaimRepository.getForAsset(a.id);
    allClaims.push(...claims);
  }

  const backupPayload = {
    exportedAt: new Date().toISOString(),
    app: 'AssetVault',
    version: 1,
    assets,
    reminders,
    warrantyClaims: allClaims,
  };

  const zip = new JSZip();
  zip.file('assetvault-backup.json', JSON.stringify(backupPayload, null, 2));

  const docsFolder = zip.folder('documents');
  if (docsFolder) {
    for (const asset of assets) {
      for (const doc of asset.documents || []) {
        try {
          const resolvedUri = resolveDocumentUri(doc.fileUri);
          const info = await FileSystem.getInfoAsync(resolvedUri);
          if (info.exists) {
            const base64 = await FileSystem.readAsStringAsync(resolvedUri, {
              encoding: FileSystem.EncodingType.Base64,
            });
            const ext = doc.fileUri.split('.').pop()?.split('?')[0] || 'bin';
            const safeName = `${doc.id}.${ext}`;
            docsFolder.file(safeName, base64, { base64: true });
          }
        } catch {
          // Skip unreadable files without aborting export
        }
      }
    }
  }

  const zipBase64 = await zip.generateAsync({ type: 'base64' });
  const dateTag = format(new Date(), 'yyyy-MM-dd');
  const exportDir = FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
  const zipUri = `${exportDir}AssetVault-Export-${dateTag}.zip`;

  await FileSystem.writeAsStringAsync(zipUri, zipBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  await shareDocument(zipUri, `AssetVault Export (${dateTag})`);
  return zipUri;
}

/**
 * Permanently deletes all user data: SQLite tables, private document files,
 * and security keys/PIN.
 */
export async function deleteAllUserData(): Promise<void> {
  await assetRepository.deleteAll();

  try {
    const docsDir = getDocumentsDirectory();
    const info = await FileSystem.getInfoAsync(docsDir);
    if (info.exists) {
      await FileSystem.deleteAsync(docsDir, { idempotent: true });
    }
  } catch (e) {
    console.warn('Failed to clear documents directory:', e);
  }

  await clearAllSecurityKeys();
}
