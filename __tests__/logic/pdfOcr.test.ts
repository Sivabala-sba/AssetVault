import {
  classifyPdfNativeError,
  getPagesToRenderCount,
  isPdfDocument,
  MAX_PDF_OCR_PAGES,
  mergeOcrPageTexts,
} from '../../src/logic/pdfOcr';

describe('pdfOcr logic', () => {
  describe('getPagesToRenderCount', () => {
    it('caps rendered pages at MAX_PDF_OCR_PAGES (3)', () => {
      expect(getPagesToRenderCount(1)).toBe(1);
      expect(getPagesToRenderCount(2)).toBe(2);
      expect(getPagesToRenderCount(3)).toBe(3);
      expect(getPagesToRenderCount(10)).toBe(MAX_PDF_OCR_PAGES);
    });

    it('returns 0 for zero, negative, or non-finite page counts', () => {
      expect(getPagesToRenderCount(0)).toBe(0);
      expect(getPagesToRenderCount(-2)).toBe(0);
      expect(getPagesToRenderCount(Number.NaN)).toBe(0);
    });
  });

  describe('mergeOcrPageTexts', () => {
    it('merges non-empty pages in order separated by double newlines', () => {
      expect(mergeOcrPageTexts(['  Page 1  ', '', '   ', 'Page 2\nLine 2', 'Page 3'])).toBe(
        'Page 1\n\nPage 2\nLine 2\n\nPage 3'
      );
    });

    it('returns empty string when all pages are blank', () => {
      expect(mergeOcrPageTexts(['', '   \n\t  '])).toBe('');
    });
  });

  describe('isPdfDocument', () => {
    it('detects PDFs by MIME type or extension', () => {
      expect(isPdfDocument('documents/bill.pdf')).toBe(true);
      expect(isPdfDocument('documents/bill.PDF?v=1')).toBe(true);
      expect(isPdfDocument('documents/doc_1', 'application/pdf')).toBe(true);
      expect(isPdfDocument('documents/photo.jpg', 'image/jpeg')).toBe(false);
    });
  });

  describe('classifyPdfNativeError', () => {
    it('maps native error codes to specific PDF OCR reasons', () => {
      expect(classifyPdfNativeError({ code: 'ERR_PDF_PASSWORD' })).toBe('PDF_PASSWORD_PROTECTED');
      expect(classifyPdfNativeError({ code: 'ERR_PDF_CORRUPT' })).toBe('PDF_CORRUPT');
      expect(classifyPdfNativeError({ code: 'ERR_PDF_RENDER' })).toBe('PDF_RENDER_FAILED');
      expect(classifyPdfNativeError(new Error('Document is encrypted'))).toBe('PDF_PASSWORD_PROTECTED');
      expect(classifyPdfNativeError(new Error('PDF is corrupted'))).toBe('PDF_CORRUPT');
    });
  });
});
