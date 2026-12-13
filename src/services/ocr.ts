import { NativeModules } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {
  getPdfPageCount,
  isPdfRendererAvailable,
  renderPdfPageToImage,
  type RenderedPdfPage,
} from '../../modules/pdf-renderer';
import {
  classifyPdfNativeError,
  getPagesToRenderCount,
  isPdfDocument,
  MAX_PDF_SIZE_BYTES,
  mergeOcrPageTexts,
  TARGET_PDF_LONG_SIDE_PX,
} from '../logic/pdfOcr';
import { resolveDocumentUri } from './documents';

export interface OcrTextBlock {
  text: string;
  lines: string[];
}

export interface OcrResult {
  fullText: string;
  blocks: OcrTextBlock[];
  engineName: string;
}

export type OcrErrorReason =
  | 'ENGINE_UNAVAILABLE'
  | 'UNSUPPORTED_FILE'
  | 'NO_TEXT_FOUND'
  | 'EXECUTION_ERROR'
  | 'PDF_PASSWORD_PROTECTED'
  | 'PDF_CORRUPT'
  | 'PDF_RENDER_FAILED'
  | 'PDF_TOO_LARGE';

export class OcrServiceError extends Error {
  constructor(
    public readonly reason: OcrErrorReason,
    message: string
  ) {
    super(message);
    this.name = 'OcrServiceError';
  }
}

/**
 * Pluggable interface for on-device OCR engines.
 * Allows swapping Google ML Kit for another local engine (e.g. Apple Vision, Tesseract)
 * without changing any classification, extraction, or UI code.
 */
export interface OcrEngine {
  readonly name: string;
  isAvailable(): boolean;
  recognizeText(imageUri: string): Promise<OcrResult>;
}

/**
 * Google ML Kit On-Device Text Recognition Engine (English / Latin script).
 * Runs 100% on-device with zero network calls or cloud uploads.
 */
export class MlKitOcrEngine implements OcrEngine {
  readonly name = 'google-mlkit-latin';

  isAvailable(): boolean {
    try {
      return Boolean(NativeModules && NativeModules.TextRecognition);
    } catch {
      return false;
    }
  }

  async recognizeText(imageUri: string): Promise<OcrResult> {
    if (!this.isAvailable()) {
      throw new OcrServiceError(
        'ENGINE_UNAVAILABLE',
        'On-device ML Kit text recognition is not linked in this runtime.'
      );
    }

    try {
      // Lazy require so environments without the native module never crash on import
      const TextRecognition = require('@react-native-ml-kit/text-recognition').default;
      const result = await TextRecognition.recognize(imageUri);

      const fullText = (result?.text || '').trim();
      const blocks: OcrTextBlock[] = Array.isArray(result?.blocks)
        ? result.blocks.map((b: any) => ({
            text: b.text || '',
            lines: Array.isArray(b.lines) ? b.lines.map((l: any) => l.text || '') : [],
          }))
        : [];

      return {
        fullText,
        blocks,
        engineName: this.name,
      };
    } catch (error: any) {
      throw new OcrServiceError(
        'EXECUTION_ERROR',
        error?.message || 'On-device OCR failed to process image.'
      );
    }
  }
}

// ── Active Engine Registry ───────────────────────────────────────────────────

let activeEngine: OcrEngine = new MlKitOcrEngine();

export function getOcrEngine(): OcrEngine {
  return activeEngine;
}

export function setOcrEngine(engine: OcrEngine): void {
  activeEngine = engine;
}

export function isImageUriSupportedForOcr(uri: string, mimeType?: string): boolean {
  if (mimeType) {
    if (mimeType.toLowerCase() === 'application/pdf') return false;
    if (mimeType.toLowerCase().startsWith('image/')) return true;
  }
  const lower = uri.toLowerCase().split('?')[0];
  return !lower.endsWith('.pdf');
}

export interface PdfRendererAdapter {
  isAvailable(): boolean;
  getPageCount(fileUri: string): Promise<number>;
  renderPageToImage(
    fileUri: string,
    pageIndex: number,
    targetLongSidePx: number
  ): Promise<RenderedPdfPage>;
  getFileSize?(fileUri: string): Promise<number | null>;
  deleteTempFile?(fileUri: string): Promise<void>;
}

const defaultPdfRendererAdapter: PdfRendererAdapter = {
  isAvailable: isPdfRendererAvailable,
  getPageCount: getPdfPageCount,
  renderPageToImage: renderPdfPageToImage,
  getFileSize: async (fileUri: string) => {
    try {
      const info = await FileSystem.getInfoAsync(fileUri);
      return info.exists && typeof (info as any).size === 'number' ? (info as any).size : null;
    } catch {
      return null;
    }
  },
  deleteTempFile: async (fileUri: string) => {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
  },
};

let activePdfRenderer: PdfRendererAdapter = defaultPdfRendererAdapter;

export function getPdfRendererAdapter(): PdfRendererAdapter {
  return activePdfRenderer;
}

export function setPdfRendererAdapter(adapter: PdfRendererAdapter): void {
  activePdfRenderer = adapter;
}

export interface RecognizeDocumentsOptions {
  onProgress?: (progress: { currentPage: number; totalPages: number }) => void;
  isCancelled?: () => boolean;
}

/**
 * Runs on-device OCR across one or more document URIs (images and/or PDFs).
 * PDFs are rendered page-by-page (at most 3 pages), processed with the same OCR
 * engine, and each temporary page image is deleted immediately after OCR.
 */
export async function recognizeDocumentsText(
  files: { uri: string; mimeType?: string }[],
  options?: RecognizeDocumentsOptions
): Promise<OcrResult> {
  const engine = getOcrEngine();

  if (!engine.isAvailable()) {
    throw new OcrServiceError(
      'ENGINE_UNAVAILABLE',
      'On-device OCR engine is not available in this environment.'
    );
  }

  const allBlocks: OcrTextBlock[] = [];
  const pageTexts: string[] = [];
  let processedSupportedInput = false;
  const pdfAdapter = getPdfRendererAdapter();

  for (const file of files) {
    if (options?.isCancelled?.()) {
      break;
    }

    if (isPdfDocument(file.uri, file.mimeType)) {
      processedSupportedInput = true;
      const resolvedPdfUri = resolveDocumentUri(file.uri);

      if (pdfAdapter.getFileSize) {
        const size = await pdfAdapter.getFileSize(resolvedPdfUri);
        if (typeof size === 'number' && size > MAX_PDF_SIZE_BYTES) {
          throw new OcrServiceError(
            'PDF_TOO_LARGE',
            'This PDF is too large for on-device text recognition.'
          );
        }
      }

      if (!pdfAdapter.isAvailable()) {
        throw new OcrServiceError(
          'PDF_RENDER_FAILED',
          'PDF rendering module is not available in this build.'
        );
      }

      let pageCount = 0;
      try {
        pageCount = await pdfAdapter.getPageCount(resolvedPdfUri);
      } catch (err) {
        const reason = classifyPdfNativeError(err);
        throw new OcrServiceError(reason, (err as any)?.message || 'Unable to open PDF.');
      }

      const pagesToRead = getPagesToRenderCount(pageCount);
      if (pagesToRead <= 0) {
        throw new OcrServiceError('PDF_CORRUPT', 'This PDF contains no readable pages.');
      }

      for (let pageIndex = 0; pageIndex < pagesToRead; pageIndex++) {
        if (options?.isCancelled?.()) {
          break;
        }
        options?.onProgress?.({ currentPage: pageIndex + 1, totalPages: pagesToRead });

        let tempImageUri: string | null = null;
        try {
          let rendered: RenderedPdfPage;
          try {
            rendered = await pdfAdapter.renderPageToImage(
              resolvedPdfUri,
              pageIndex,
              TARGET_PDF_LONG_SIDE_PX
            );
          } catch (err) {
            const reason = classifyPdfNativeError(err);
            throw new OcrServiceError(reason, (err as any)?.message || 'Failed to render PDF page.');
          }

          tempImageUri = rendered.uri;

          if (typeof __DEV__ !== 'undefined' && __DEV__) {
            console.log(
              `[PDF OCR] Rendered page ${pageIndex + 1}/${pagesToRead}: ${rendered.width}x${rendered.height}px`
            );
          }

          if (isImageUriSupportedForOcr(rendered.uri, 'image/jpeg')) {
            const res = await engine.recognizeText(rendered.uri);
            if (res.fullText) {
              pageTexts.push(res.fullText);
              allBlocks.push(...res.blocks);
            }
          }
        } finally {
          if (tempImageUri && pdfAdapter.deleteTempFile) {
            await pdfAdapter.deleteTempFile(tempImageUri);
          }
        }
      }
      continue;
    }

    if (isImageUriSupportedForOcr(file.uri, file.mimeType)) {
      processedSupportedInput = true;
      const resolvedUri = resolveDocumentUri(file.uri);
      const res = await engine.recognizeText(resolvedUri);
      if (res.fullText) {
        pageTexts.push(res.fullText);
        allBlocks.push(...res.blocks);
      }
    }
  }

  if (!processedSupportedInput) {
    throw new OcrServiceError(
      'UNSUPPORTED_FILE',
      'Only image and PDF files are supported for on-device OCR.'
    );
  }

  const combined = mergeOcrPageTexts(pageTexts);
  if (!combined) {
    throw new OcrServiceError(
      'NO_TEXT_FOUND',
      'No readable text could be detected in the captured document(s).'
    );
  }

  return {
    fullText: combined,
    blocks: allBlocks,
    engineName: engine.name,
  };
}
