import { Paths, Directory, File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Share, Platform, Alert, Linking } from 'react-native';
import { generateId } from '../utils/id';
import type { AssetDocument, DocumentType } from '../types/models';

// Safe require for expo-sharing in case native module is missing in some environments
let cachedSharing: any = undefined;
function getSharingModule(): any {
  if (cachedSharing !== undefined) return cachedSharing;
  try {
    cachedSharing = require('expo-sharing');
    return cachedSharing;
  } catch {
    cachedSharing = null;
    return null;
  }
}

/**
 * Returns the app's permanent base document directory URI (never cache).
 */
export function getPermanentBaseDirectory(): string {
  try {
    if (Paths && Paths.document && Paths.document.uri) {
      const u = Paths.document.uri;
      return u.endsWith('/') ? u : `${u}/`;
    }
  } catch {}

  if (FileSystem.documentDirectory) {
    const d = FileSystem.documentDirectory;
    return d.endsWith('/') ? d : `${d}/`;
  }

  return '';
}

/**
 * Returns the permanent private directory URI for storing documents.
 */
export function getDocumentsDirectory(): string {
  return `${getPermanentBaseDirectory()}documents/`;
}

export function getMediaDirectory(): string {
  return `${getPermanentBaseDirectory()}media/`;
}

async function ensurePrivateSubdirectory(folder: 'documents' | 'media'): Promise<string> {
  const dirUri = folder === 'media' ? getMediaDirectory() : getDocumentsDirectory();
  try {
    const dir = new Directory(dirUri);
    if (!dir.exists) {
      dir.create({ idempotent: true });
    }
    return dirUri;
  } catch {}

  try {
    const info = await FileSystem.getInfoAsync(dirUri);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
    }
  } catch (e) {
    console.warn(`ensurePrivateSubdirectory(${folder}) warning:`, e);
  }
  return dirUri;
}

/**
 * Resolves a stored document path (relative like "documents/doc_123.jpg" or legacy absolute URI)
 * into a full file:// URI ready for <Image>, Sharing, FileSystem, or OCR.
 */
export function resolveDocumentUri(storedPath?: string | null): string {
  if (!storedPath) return '';
  if (/^(file:\/\/|content:\/\/|https?:\/\/|data:)/i.test(storedPath)) {
    return storedPath;
  }
  const cleanRel = storedPath.replace(/^\/+/, '');
  const base = getPermanentBaseDirectory();
  return base ? `${base}${cleanRel}` : storedPath;
}

/**
 * Ensures the private documents directory exists.
 */
export async function ensureDocumentsDirectory(): Promise<string> {
  const dirUri = getDocumentsDirectory();

  // Try modern Directory first
  try {
    const dir = new Directory(dirUri);
    if (!dir.exists) {
      dir.create({ idempotent: true });
    }
    return dirUri;
  } catch {}

  // Fallback to legacy makeDirectoryAsync
  try {
    const info = await FileSystem.getInfoAsync(dirUri);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
    }
  } catch (e) {
    console.warn('ensureDocumentsDirectory fallback warning:', e);
  }

  return dirUri;
}

/**
 * Copies a source file (from camera/gallery/cache/picker) into the app's
 * permanent private documents directory (never cache), keeping the original untouched,
 * and returns the relative path (e.g. "documents/doc_xxx.jpg").
 */
export async function saveFileToPrivateStorage(
  sourceUri: string,
  preferredExtension?: string
): Promise<string> {
  const baseDir = getPermanentBaseDirectory();
  if (!baseDir) {
    // Pure Jest / non-device test environment without native documentDirectory
    return sourceUri;
  }

  const dir = await ensureDocumentsDirectory();

  // Extract extension from URI or fallback
  let ext = preferredExtension;
  if (!ext) {
    const parts = sourceUri.split('.');
    ext = parts.length > 1 ? parts.pop()?.split('?')[0] : 'pdf';
  }
  ext = ext?.toLowerCase() || 'pdf';

  const filename = `${generateId('doc')}.${ext}`;
  const relativePath = `documents/${filename}`;
  const destUri = dir.endsWith('/') ? `${dir}${filename}` : `${dir}/${filename}`;

  // Method 1: Modern SDK 58 File.copy
  try {
    const srcFile = new File(sourceUri);
    const dstFile = new File(destUri);
    await srcFile.copy(dstFile);
    return relativePath;
  } catch (errModern) {
    // Method 2: Legacy FileSystem.copyAsync
    try {
      await FileSystem.copyAsync({
        from: sourceUri,
        to: destUri,
      });
      return relativePath;
    } catch (errLegacy) {
      // Method 3: Read and write base64 (bulletproof for Android content:// and virtual URIs)
      try {
        const base64 = await FileSystem.readAsStringAsync(sourceUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        await FileSystem.writeAsStringAsync(destUri, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        return relativePath;
      } catch (errBase64) {
        console.error('Failed to copy file to permanent documents directory:', {
          errModern,
          errLegacy,
          errBase64,
        });
        throw new Error('Could not save file to permanent storage.');
      }
    }
  }
}

/**
 * Deletes a file from the app's private storage.
 */
export async function deleteFileFromPrivateStorage(fileUri: string): Promise<void> {
  const resolvedUri = resolveDocumentUri(fileUri);
  if (!resolvedUri) return;

  try {
    const file = new File(resolvedUri);
    if (file.exists) {
      file.delete();
      return;
    }
  } catch {}

  try {
    const info = await FileSystem.getInfoAsync(resolvedUri);
    if (info.exists) {
      await FileSystem.deleteAsync(resolvedUri, { idempotent: true });
    }
  } catch (e) {
    console.warn('Error deleting file from storage:', e);
  }
}

/**
 * Opens / previews a document with the system's native viewer.
 * On iOS: Quick Look or PDF viewer.
 * On Android: ACTION_VIEW or system reader.
 */
export async function openDocument(
  fileUri: string,
  title: string = 'Asset Document'
): Promise<boolean> {
  const resolvedUri = resolveDocumentUri(fileUri);

  // 1. Try modern SDK 58 File.preview
  try {
    const file = new File(resolvedUri);
    if (file && (await file.canPreview())) {
      await file.preview({ title });
      return true;
    }
  } catch (e) {
    // continue to next method
  }

  // 2. Try expo-sharing shareAsync (handles open/view with system apps)
  const sharing = getSharingModule();
  if (sharing && sharing.isAvailableAsync) {
    try {
      const isAvailable = await sharing.isAvailableAsync();
      if (isAvailable) {
        await sharing.shareAsync(resolvedUri, {
          dialogTitle: title,
          mimeType: resolvedUri.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
          UTI: resolvedUri.toLowerCase().endsWith('.pdf') ? 'com.adobe.pdf' : 'public.jpeg',
        });
        return true;
      }
    } catch (e) {
      console.warn('expo-sharing failed for openDocument:', e);
    }
  }

  // 3. Fallback to Linking.openURL
  try {
    const canOpen = await Linking.canOpenURL(resolvedUri);
    if (canOpen) {
      await Linking.openURL(resolvedUri);
      return true;
    }
  } catch {}

  // 4. Fallback to Share.share
  try {
    await Share.share({ title, url: resolvedUri });
    return true;
  } catch (e) {
    console.error('All open/view options failed:', e);
    return false;
  }
}

/**
 * Shares a document via system Share sheet.
 */
export async function shareDocument(
  fileUri: string,
  title: string = 'Asset Document'
): Promise<void> {
  const resolvedUri = resolveDocumentUri(fileUri);
  const sharing = getSharingModule();
  if (sharing && sharing.isAvailableAsync) {
    try {
      const isAvailable = await sharing.isAvailableAsync();
      if (isAvailable) {
        const lower = resolvedUri.toLowerCase();
        const mimeType = lower.endsWith('.pdf')
          ? 'application/pdf'
          : lower.endsWith('.zip')
          ? 'application/zip'
          : lower.endsWith('.avbackup')
          ? 'application/octet-stream'
          : 'image/jpeg';
        const UTI = lower.endsWith('.pdf')
          ? 'com.adobe.pdf'
          : lower.endsWith('.zip')
          ? 'public.zip-archive'
          : lower.endsWith('.avbackup')
          ? 'public.data'
          : 'public.jpeg';
        await sharing.shareAsync(resolvedUri, {
          dialogTitle: title,
          mimeType,
          UTI,
        });
        return;
      }
    } catch (e) {
      console.warn('expo-sharing failed, falling back to Share.share:', e);
    }
  }

  // Fallback to React Native's Share API
  try {
    await Share.share({
      title,
      url: resolvedUri,
    });
  } catch (e) {
    console.error('Share failed:', e);
  }
}

// ── Permission Helpers ───────────────────────────────────────────────────────

export async function requestCameraAccess(): Promise<boolean> {
  try {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    return status === ImagePicker.PermissionStatus.GRANTED;
  } catch {
    return false;
  }
}

export async function checkCameraAccess(): Promise<boolean> {
  try {
    const { status } = await ImagePicker.getCameraPermissionsAsync();
    return status === ImagePicker.PermissionStatus.GRANTED;
  } catch {
    return false;
  }
}

export async function requestGalleryAccess(): Promise<boolean> {
  try {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    return status === ImagePicker.PermissionStatus.GRANTED;
  } catch {
    return false;
  }
}

// ── Document Pickers ─────────────────────────────────────────────────────────

export interface PickedDocumentResult {
  uri: string;
  name: string;
  mimeType: string;
}

/**
 * Picks images from the device photo gallery.
 */
export async function pickImagesFromGallery(
  allowsMultiple: boolean = true
): Promise<PickedDocumentResult[]> {
  const hasPermission = await requestGalleryAccess();
  if (!hasPermission) {
    throw new Error('PERMISSION_DENIED');
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsMultipleSelection: allowsMultiple,
    quality: 0.9,
  });

  if (result.canceled || !result.assets) {
    return [];
  }

  const results: PickedDocumentResult[] = [];
  for (const asset of result.assets) {
    const savedUri = await saveFileToPrivateStorage(asset.uri, 'jpg');
    results.push({
      uri: savedUri,
      name: asset.fileName || `Photo-${Date.now()}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
    });
  }

  return results;
}

/**
 * Picks documents (PDFs or Images) from the file system.
 */
export async function pickDocumentsFromFiles(
  allowsMultiple: boolean = true
): Promise<PickedDocumentResult[]> {
  try {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'application/x-pdf', 'image/*'],
      multiple: allowsMultiple,
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets) {
      return [];
    }

    const results: PickedDocumentResult[] = [];
    for (const asset of result.assets) {
      const hasDot = Boolean(asset.name && asset.name.includes('.'));
      const rawExt = hasDot ? asset.name!.split('.').pop()?.toLowerCase() : undefined;
      const isPdfMime = asset.mimeType?.toLowerCase().includes('pdf');
      const ext = rawExt || (isPdfMime ? 'pdf' : 'jpg');
      const normalizedMime =
        asset.mimeType && asset.mimeType !== 'application/octet-stream'
          ? asset.mimeType
          : ext === 'pdf'
          ? 'application/pdf'
          : 'image/jpeg';

      const savedUri = await saveFileToPrivateStorage(asset.uri, ext);
      results.push({
        uri: savedUri,
        name: asset.name || `Document-${Date.now()}.${ext}`,
        mimeType: normalizedMime,
      });
    }

    return results;
  } catch (e: any) {
    if (e.message?.includes('cancelled')) return [];
    console.error('pickDocumentsFromFiles error:', e);
    throw e;
  }
}

/**
 * Launches the camera to capture a photo with edge/crop adjustment.
 */
export async function capturePhotoFromCamera(
  allowsEditing: boolean = true
): Promise<PickedDocumentResult | null> {
  const hasPermission = await requestCameraAccess();
  if (!hasPermission) {
    throw new Error('CAMERA_PERMISSION_DENIED');
  }

  const result = await ImagePicker.launchCameraAsync({
    allowsEditing,
    quality: 0.9,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const savedUri = await saveFileToPrivateStorage(asset.uri, 'jpg');

  return {
    uri: savedUri,
    name: asset.fileName || `Scan-${Date.now()}.jpg`,
    mimeType: asset.mimeType || 'image/jpeg',
  };
}

/**
 * Writes base64 file content directly into permanent private storage (`documents/` or `media/`),
 * returning a newly generated relative path.
 */
export async function saveBase64ToPrivateStorage(
  base64: string,
  folder: 'documents' | 'media' = 'documents',
  preferredExtension: string = 'bin'
): Promise<string> {
  const baseDir = getPermanentBaseDirectory();
  const cleanExt = preferredExtension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const prefix = folder === 'media' ? 'med' : 'doc';
  const filename = `${generateId(prefix)}.${cleanExt}`;
  const relativePath = `${folder}/${filename}`;

  if (!baseDir) {
    // Pure Jest fallback without native documentDirectory
    return relativePath;
  }

  const dirUri = await ensurePrivateSubdirectory(folder);
  const destUri = dirUri.endsWith('/') ? `${dirUri}${filename}` : `${dirUri}/${filename}`;
  await FileSystem.writeAsStringAsync(destUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return relativePath;
}

export interface PickedZipResult {
  uri: string;
  name: string;
  size?: number;
}

/**
 * Picks a .avbackup or .zip backup archive using the system file picker.
 */
export async function pickBackupZipFile(): Promise<PickedZipResult | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', '*/*'],
    multiple: false,
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const name = asset.name || 'backup.zip';
  const lower = name.toLowerCase();
  if (
    !lower.endsWith('.zip') &&
    !lower.endsWith('.avbackup') &&
    !asset.mimeType?.toLowerCase().includes('zip')
  ) {
    throw new Error('NOT_A_ZIP_FILE');
  }

  return {
    uri: asset.uri,
    name,
    size: asset.size,
  };
}
