import {
  getOcrEngine,
  setOcrEngine,
  recognizeDocumentsText,
  OcrEngine,
  OcrServiceError,
} from '../../src/services/ocr';

describe('OCR Service & Swappable Engine Interface', () => {
  const originalEngine = getOcrEngine();

  afterEach(() => {
    setOcrEngine(originalEngine);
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

  it('throws UNSUPPORTED_FILE when only PDFs are passed', async () => {
    setOcrEngine({
      name: 'mock-available',
      isAvailable: () => true,
      recognizeText: async () => ({ fullText: 'ok', blocks: [], engineName: 'mock-available' }),
    });

    await expect(
      recognizeDocumentsText([{ uri: 'file:///bill.pdf', mimeType: 'application/pdf' }])
    ).rejects.toMatchObject({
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
});
