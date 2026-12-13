export const MAX_PDF_OCR_PAGES = 3;
export const MAX_PDF_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
export const TARGET_PDF_LONG_SIDE_PX = 1800;

export type PdfOcrErrorReason =
  | 'PDF_PASSWORD_PROTECTED'
  | 'PDF_CORRUPT'
  | 'PDF_RENDER_FAILED'
  | 'PDF_TOO_LARGE';

/**
 * Returns true if the document is a PDF based on MIME type or file extension.
 */
export function isPdfDocument(uri: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().includes('pdf')) {
    return true;
  }
  const clean = uri.toLowerCase().split('?')[0];
  return clean.endsWith('.pdf');
}

/**
 * Caps rendered PDF pages to `min(totalPages, maxPages)`.
 */
export function getPagesToRenderCount(
  totalPages: number,
  maxPages: number = MAX_PDF_OCR_PAGES
): number {
  if (!Number.isFinite(totalPages) || totalPages <= 0) return 0;
  return Math.min(Math.floor(totalPages), Math.max(1, Math.floor(maxPages)));
}

/**
 * Merges recognized page/document texts in order, ignoring empty/whitespace-only entries.
 */
export function mergeOcrPageTexts(pageTexts: string[]): string {
  return pageTexts
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .join('\n\n')
    .trim();
}

/**
 * Maps native PdfRenderer errors to specific PDF OCR error reasons.
 */
export function classifyPdfNativeError(error: unknown): Exclude<PdfOcrErrorReason, 'PDF_TOO_LARGE'> {
  const code = typeof (error as any)?.code === 'string' ? (error as any).code : '';
  const msg = typeof (error as any)?.message === 'string' ? (error as any).message.toLowerCase() : '';

  if (code === 'ERR_PDF_PASSWORD' || msg.includes('password') || msg.includes('encrypted') || msg.includes('security')) {
    return 'PDF_PASSWORD_PROTECTED';
  }
  if (code === 'ERR_PDF_CORRUPT' || msg.includes('corrupt') || msg.includes('unreadable') || msg.includes('does not exist')) {
    return 'PDF_CORRUPT';
  }
  return 'PDF_RENDER_FAILED';
}
