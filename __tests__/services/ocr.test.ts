import {
  getOcrEngine,
  setOcrEngine,
  getPdfRendererAdapter,
  setPdfRendererAdapter,
  recognizeDocumentsText,
  OcrEngine,
  OcrServiceError,
} from '../../src/services/ocr';
import { MAX_PDF_SIZE_BYTES } from '../../src/logic/pdfOcr';

describe('OCR Service & Swappable Engine Interface', () => {
  const originalEngine = getOcrEngine();
  const originalPdfAdapter = getPdfRendererAdapter();

  afterEach(() => {
    setOcrEngine(originalEngine);
    setPdfRendererAdapter(originalPdfAdapter);
  });

  it('supports swapping OCR engines via setOcrEngine', async () => {
    const mockEngine: OcrEngine = {
      name: 'mock-test-engine',
      isAvailable: () => true,
      recognizeText: async (uri: string) => ({
        fullText: `Recognized from ${uri}`,
        blocks: [{ text: `Recognized from ${uri}`, lines: [] }],
        engineName: 'mock-test-engine',
      }),
    };

    setOcrEngine(mockEngine);
    const result = await recognizeDocumentsText([
      { uri: 'file:///page1.jpg', mimeType: 'image/jpeg' },
      { uri: 'file:///page2.jpg', mimeType: 'image/jpeg' },
    ]);

    expect(result.engineName).toBe('mock-test-engine');
    expect(result.fullText).toContain('Recognized from file:///page1.jpg');
    expect(result.fullText).toContain('Recognized from file:///page2.jpg');
  });

  it('throws UNSUPPORTED_FILE when no files are provided', async () => {
    setOcrEngine({
      name: 'mock-available',
      isAvailable: () => true,
      recognizeText: async () => ({ fullText: 'ok', blocks: [], engineName: 'mock-available' }),
    });

    await expect(recognizeDocumentsText([])).rejects.toMatchObject({
      name: 'OcrServiceError',
      reason: 'UNSUPPORTED_FILE',
    });
  });

  it('throws ENGINE_UNAVAILABLE when engine reports not available', async () => {
    setOcrEngine({
      name: 'unavailable-engine',
      isAvailable: () => false,
      recognizeText: async () => ({ fullText: '', blocks: [], engineName: 'unavailable-engine' }),
    });

    await expect(
      recognizeDocumentsText([{ uri: 'file:///bill.jpg', mimeType: 'image/jpeg' }])
    ).rejects.toBeInstanceOf(OcrServiceError);
  });

  it('throws NO_TEXT_FOUND when OCR returns empty text', async () => {
    setOcrEngine({
      name: 'empty-engine',
      isAvailable: () => true,
      recognizeText: async () => ({ fullText: '   ', blocks: [], engineName: 'empty-engine' }),
    });

    await expect(
      recognizeDocumentsText([{ uri: 'file:///blank.jpg', mimeType: 'image/jpeg' }])
    ).rejects.toMatchObject({
      reason: 'NO_TEXT_FOUND',
    });
  });

  it('renders at most 3 PDF pages sequentially, cleans up temp images, and merges text in order', async () => {
    const deleted: string[] = [];
    const progressEvents: { currentPage: number; totalPages: number }[] = [];

    setOcrEngine({
      name: 'mock-mlkit',
      isAvailable: () => true,
      recognizeText: async (uri: string) => ({
        fullText: `Text(${uri})`,
        blocks: [{ text: `Text(${uri})`, lines: [] }],
        engineName: 'mock-mlkit',
      }),
    });

    setPdfRendererAdapter({
      isAvailable: () => true,
      getPageCount: async () => 5,
      renderPageToImage: async (_uri, pageIndex) => ({
        uri: `file:///cache/page_${pageIndex}.jpg`,
        width: 1272,
        height: 1800,
      }),
      getFileSize: async () => 1024 * 500,
      deleteTempFile: async (uri) => {
        deleted.push(uri);
      },
    });

    const result = await recognizeDocumentsText(
      [
        { uri: 'file:///cover.jpg', mimeType: 'image/jpeg' },
        { uri: 'documents/invoice.pdf', mimeType: 'application/pdf' },
      ],
      { onProgress: (p) => progressEvents.push(p) }
    );

    expect(progressEvents).toEqual([
      { currentPage: 1, totalPages: 3 },
      { currentPage: 2, totalPages: 3 },
      { currentPage: 3, totalPages: 3 },
    ]);
    expect(deleted).toEqual([
      'file:///cache/page_0.jpg',
      'file:///cache/page_1.jpg',
      'file:///cache/page_2.jpg',
    ]);
    expect(result.fullText).toBe(
      'Text(file:///cover.jpg)\n\nText(file:///cache/page_0.jpg)\n\nText(file:///cache/page_1.jpg)\n\nText(file:///cache/page_2.jpg)'
    );
  });

  it('deletes temp image even when OCR fails and surfaces specific PDF errors', async () => {
    const deleted: string[] = [];
    setOcrEngine({
      name: 'mock-mlkit',
      isAvailable: () => true,
      recognizeText: async () => {
        throw new Error('Unexpected failure');
      },
    });

    setPdfRendererAdapter({
      isAvailable: () => true,
      getPageCount: async () => 1,
      renderPageToImage: async () => ({
        uri: 'file:///cache/fail_page.jpg',
        width: 1200,
        height: 1800,
      }),
      deleteTempFile: async (uri) => {
        deleted.push(uri);
      },
    });

    await expect(
      recognizeDocumentsText([{ uri: 'documents/doc.pdf', mimeType: 'application/pdf' }])
    ).rejects.toThrow('Unexpected failure');
    expect(deleted).toEqual(['file:///cache/fail_page.jpg']);

    // Password-protected PDF
    setPdfRendererAdapter({
      isAvailable: () => true,
      getPageCount: async () => {
        throw Object.assign(new Error('Password protected'), { code: 'ERR_PDF_PASSWORD' });
      },
      renderPageToImage: async () => ({ uri: '', width: 0, height: 0 }),
    });
    await expect(
      recognizeDocumentsText([{ uri: 'documents/locked.pdf', mimeType: 'application/pdf' }])
    ).rejects.toMatchObject({ reason: 'PDF_PASSWORD_PROTECTED' });

    // Oversized PDF
    setPdfRendererAdapter({
      isAvailable: () => true,
      getPageCount: async () => 1,
      renderPageToImage: async () => ({ uri: '', width: 0, height: 0 }),
      getFileSize: async () => MAX_PDF_SIZE_BYTES + 1,
    });
    await expect(
      recognizeDocumentsText([{ uri: 'documents/huge.pdf', mimeType: 'application/pdf' }])
    ).rejects.toMatchObject({ reason: 'PDF_TOO_LARGE' });
  });
});
