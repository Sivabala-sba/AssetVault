import { requireOptionalNativeModule } from 'expo-modules-core';

export interface RenderedPdfPage {
  uri: string;
  width: number;
  height: number;
}

interface NativePdfRendererModule {
  getPageCount(fileUri: string): Promise<number>;
  renderPageToImage(
    fileUri: string,
    pageIndex: number,
    targetLongSidePx: number
  ): Promise<RenderedPdfPage>;
}

const nativeModule = requireOptionalNativeModule<NativePdfRendererModule>('PdfRenderer');

export function isPdfRendererAvailable(): boolean {
  return Boolean(
    nativeModule &&
      typeof nativeModule.getPageCount === 'function' &&
      typeof nativeModule.renderPageToImage === 'function'
  );
}

export async function getPdfPageCount(fileUri: string): Promise<number> {
  if (!nativeModule) {
    throw new Error('PdfRenderer native module is not available.');
  }
  return nativeModule.getPageCount(fileUri);
}

export async function renderPdfPageToImage(
  fileUri: string,
  pageIndex: number,
  targetLongSidePx: number = 1800
): Promise<RenderedPdfPage> {
  if (!nativeModule) {
    throw new Error('PdfRenderer native module is not available.');
  }
  return nativeModule.renderPageToImage(fileUri, pageIndex, targetLongSidePx);
}
