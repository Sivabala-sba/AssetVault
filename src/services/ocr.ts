import { NativeModules } from 'react-native';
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

export type OcrErrorReason = 'ENGINE_UNAVAILABLE' | 'UNSUPPORTED_FILE' | 'NO_TEXT_FOUND' | 'EXECUTION_ERROR';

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

/**
 * Runs on-device OCR across one or more document image URIs.
 * Combines text from multi-page captures cleanly.
 */
export async function recognizeDocumentsText(
  files: { uri: string; mimeType?: string }[]
): Promise<OcrResult> {
  const engine = getOcrEngine();

  if (!engine.isAvailable()) {
    throw new OcrServiceError(
      'ENGINE_UNAVAILABLE',
      'On-device OCR engine is not available in this environment.'
    );
  }

  const imageFiles = files.filter((f) => isImageUriSupportedForOcr(f.uri, f.mimeType));
  if (imageFiles.length === 0) {
    throw new OcrServiceError(
      'UNSUPPORTED_FILE',
      'Only image files are supported for on-device OCR.'
    );
  }

  const allBlocks: OcrTextBlock[] = [];
  const pageTexts: string[] = [];

  for (const file of imageFiles) {
    const resolvedUri = resolveDocumentUri(file.uri);
    const res = await engine.recognizeText(resolvedUri);
    if (res.fullText) {
      pageTexts.push(res.fullText);
      allBlocks.push(...res.blocks);
    }
  }

  const combined = pageTexts.join('\n\n').trim();
  if (!combined) {
    throw new OcrServiceError(
      'NO_TEXT_FOUND',
      'No readable text could be detected in the captured image(s).'
    );
  }

  return {
    fullText: combined,
    blocks: allBlocks,
    engineName: engine.name,
  };
}
