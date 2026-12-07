import * as FileSystem from 'expo-file-system/legacy';
import {
  buildClaimPacketHtml,
  ClaimChecklistData,
  EmbeddedImageItem,
} from '../logic/warrantyClaim';
import {
  saveFileToPrivateStorage,
  getDocumentsDirectory,
  ensureDocumentsDirectory,
  resolveDocumentUri,
} from './documents';
import { generateId } from '../utils/id';
import type { Asset } from '../types/models';

function getExpoPrint(): any {
  try {
    return require('expo-print');
  } catch {
    return null;
  }
}

async function readImageAsDataUri(uri: string): Promise<string | null> {
  try {
    const resolved = resolveDocumentUri(uri);
    const base64 = await FileSystem.readAsStringAsync(resolved, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (!base64) return null;
    const lower = resolved.toLowerCase();
    const mime = lower.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${base64}`;
  } catch {
    return null;
  }
}

function isVideoUri(uri: string): boolean {
  const lower = uri.toLowerCase().split('?')[0];
  return (
    lower.endsWith('.mp4') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.m4v') ||
    lower.endsWith('.avi') ||
    lower.endsWith('.mkv')
  );
}

/**
 * Generates a downloadable PDF Warranty Claim Packet and saves it into private storage.
 */
export async function generateClaimPacketPdf(params: {
  asset: Asset;
  checklist: ClaimChecklistData;
  issueDescription: string;
  mediaUris: string[];
  notes?: string;
}): Promise<string> {
  const { asset, checklist, issueDescription, mediaUris, notes } = params;

  const problemPhotos: EmbeddedImageItem[] = [];
  const videoAttachmentNames: string[] = [];

  for (let i = 0; i < mediaUris.length; i++) {
    const uri = mediaUris[i];
    if (isVideoUri(uri)) {
      const name = uri.split('/').pop() || `Problem Video ${i + 1}`;
      videoAttachmentNames.push(name);
    } else {
      const dataUri = await readImageAsDataUri(uri);
      if (dataUri) {
        problemPhotos.push({
          title: `Problem Photo ${problemPhotos.length + 1}`,
          dataUri,
        });
      }
    }
  }

  const attachedDocImages: EmbeddedImageItem[] = [];
  const pdfAttachmentNames: string[] = [];

  for (const doc of checklist.attachedDocuments) {
    const isPdf =
      doc.mimeType === 'application/pdf' ||
      doc.fileUri.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      pdfAttachmentNames.push(doc.title || doc.type);
    } else {
      const dataUri = await readImageAsDataUri(doc.fileUri);
      if (dataUri) {
        attachedDocImages.push({
          title: doc.title || doc.type,
          dataUri,
        });
      }
    }
  }

  const html = buildClaimPacketHtml({
    asset,
    checklist,
    issueDescription,
    notes,
    problemPhotos,
    attachedDocImages,
    videoAttachmentNames,
    pdfAttachmentNames,
    generatedAt: new Date().toISOString(),
  });

  const Print = getExpoPrint();
  if (Print && Print.printToFileAsync) {
    try {
      const { uri } = await Print.printToFileAsync({ html });
      const savedPdfUri = await saveFileToPrivateStorage(uri, 'pdf');
      return savedPdfUri;
    } catch (e) {
      console.warn('expo-print failed, falling back to HTML packet:', e);
    }
  }

  // Fallback if native expo-print is unavailable in test/mock runtime
  await ensureDocumentsDirectory();
  const dir = getDocumentsDirectory();
  const fallbackUri = `${dir}${generateId('claim')}.html`;
  try {
    await FileSystem.writeAsStringAsync(fallbackUri, html);
  } catch {
    // ignore in pure mock runtime
  }
  return fallbackUri;
}
