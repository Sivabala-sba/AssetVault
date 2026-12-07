const mockCopyAsync = jest.fn().mockResolvedValue(undefined);
const mockMakeDirectoryAsync = jest.fn().mockResolvedValue(undefined);
const mockGetInfoAsync = jest.fn().mockResolvedValue({ exists: true });

jest.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///data/user/0/com.assetvault/files/' },
    cache: { uri: 'file:///data/user/0/com.assetvault/cache/' },
  },
  documentDirectory: 'file:///data/user/0/com.assetvault/files/',
  cacheDirectory: 'file:///data/user/0/com.assetvault/cache/',
  getInfoAsync: (...args: any[]) => mockGetInfoAsync(...args),
  makeDirectoryAsync: (...args: any[]) => mockMakeDirectoryAsync(...args),
  copyAsync: (...args: any[]) => mockCopyAsync(...args),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///data/user/0/com.assetvault/files/',
  cacheDirectory: 'file:///data/user/0/com.assetvault/cache/',
  getInfoAsync: (...args: any[]) => mockGetInfoAsync(...args),
  makeDirectoryAsync: (...args: any[]) => mockMakeDirectoryAsync(...args),
  copyAsync: (...args: any[]) => mockCopyAsync(...args),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

const mockGetDocumentAsync = jest.fn();

jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (...args: any[]) => mockGetDocumentAsync(...args),
}));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-intent-launcher', () => ({}), { virtual: true });

import * as FileSystem from 'expo-file-system';
import {
  getDocumentsDirectory,
  resolveDocumentUri,
  saveFileToPrivateStorage,
  pickDocumentsFromFiles,
} from '../../src/services/documents';

describe('Document permanent storage & URI resolution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (FileSystem as any).Paths.document = {
      uri: 'file:///data/user/0/com.assetvault/files/',
    };
    (FileSystem as any).documentDirectory = 'file:///data/user/0/com.assetvault/files/';
  });

  it('uses permanent document directory and never falls back to cacheDirectory', () => {
    const dir = getDocumentsDirectory();
    expect(dir).toBe('file:///data/user/0/com.assetvault/files/documents/');
    expect(dir).not.toContain('cache');
  });

  it('resolves relative paths against permanent document directory', () => {
    expect(resolveDocumentUri('documents/doc_123.jpg')).toBe(
      'file:///data/user/0/com.assetvault/files/documents/doc_123.jpg'
    );
    expect(resolveDocumentUri('/documents/doc_123.jpg')).toBe(
      'file:///data/user/0/com.assetvault/files/documents/doc_123.jpg'
    );
  });

  it('passes through legacy file://, content://, http(s)://, and data: URIs unchanged', () => {
    expect(resolveDocumentUri('file:///legacy/path/doc.jpg')).toBe(
      'file:///legacy/path/doc.jpg'
    );
    expect(resolveDocumentUri('content://media/external/images/1')).toBe(
      'content://media/external/images/1'
    );
    expect(resolveDocumentUri('https://example.com/doc.pdf')).toBe(
      'https://example.com/doc.pdf'
    );
    expect(resolveDocumentUri('data:image/png;base64,abc')).toBe(
      'data:image/png;base64,abc'
    );
    expect(resolveDocumentUri('')).toBe('');
    expect(resolveDocumentUri(null)).toBe('');
    expect(resolveDocumentUri(undefined)).toBe('');
  });

  it('copies attached files to permanent documents/ directory and returns relative path', async () => {
    const relativePath = await saveFileToPrivateStorage(
      'file:///data/user/0/com.assetvault/cache/ImagePicker/temp.jpg',
      'jpg'
    );

    expect(relativePath).toMatch(/^documents\/doc-.*\.jpg$/);
    expect(mockCopyAsync).toHaveBeenCalledWith({
      from: 'file:///data/user/0/com.assetvault/cache/ImagePicker/temp.jpg',
      to: `file:///data/user/0/com.assetvault/files/${relativePath}`,
    });
  });

  it('picks PDFs with missing extension or octet-stream mimeType and normalizes to .pdf', async () => {
    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///data/user/0/com.assetvault/cache/DocumentPicker/1234',
          name: 'WarrantyCertificate',
          mimeType: 'application/pdf',
        },
        {
          uri: 'file:///data/user/0/com.assetvault/cache/DocumentPicker/invoice.pdf',
          name: 'invoice.pdf',
          mimeType: 'application/octet-stream',
        },
      ],
    });

    const picked = await pickDocumentsFromFiles(true);
    expect(picked).toHaveLength(2);
    expect(picked[0].uri).toMatch(/^documents\/doc-.*\.pdf$/);
    expect(picked[0].mimeType).toBe('application/pdf');
    expect(picked[1].uri).toMatch(/^documents\/doc-.*\.pdf$/);
    expect(picked[1].mimeType).toBe('application/pdf');
  });
});
