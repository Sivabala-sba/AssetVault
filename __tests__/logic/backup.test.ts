import {
  assertSafeZipEntries,
  BackupValidationError,
  isReminderPastDue,
  isSafeZipEntryPath,
  normalizeImportedReminderStatus,
  parseAndValidateBackupPayload,
  planMergeDecisions,
  resolveZipEntryForDocument,
  rewriteBackupPath,
  validateReferencedFilesInZip,
} from '../../src/logic/backup';

describe('Backup validation, merge & path rewriting logic', () => {
  it('guards against path traversal and unsafe zip entries', () => {
    expect(isSafeZipEntryPath('assetvault-backup.json')).toBe(true);
    expect(isSafeZipEntryPath('documents/doc-1.jpg')).toBe(true);
    expect(isSafeZipEntryPath('media/photo_1.png')).toBe(true);

    expect(isSafeZipEntryPath('../secret.txt')).toBe(false);
    expect(isSafeZipEntryPath('documents/../../etc/passwd')).toBe(false);
    expect(isSafeZipEntryPath('/abs/path.jpg')).toBe(false);
    expect(isSafeZipEntryPath('C:\\windows\\file.txt')).toBe(false);
    expect(isSafeZipEntryPath('bad\0name.txt')).toBe(false);

    expect(() => assertSafeZipEntries(['documents/a.jpg', '../evil.txt'])).toThrow(
      BackupValidationError
    );
  });

  it('rejects non-AssetVault JSON and newer schemaVersions', () => {
    expect(() => parseAndValidateBackupPayload('not json')).toThrow(BackupValidationError);
    expect(() =>
      parseAndValidateBackupPayload(JSON.stringify({ app: 'OtherApp', assets: [] }))
    ).toThrow(BackupValidationError);

    try {
      parseAndValidateBackupPayload(
        JSON.stringify({ appName: 'AssetVault', schemaVersion: 99, assets: [] })
      );
      fail('Expected UNSUPPORTED_SCHEMA_VERSION');
    } catch (err) {
      expect(err).toBeInstanceOf(BackupValidationError);
      expect((err as BackupValidationError).code).toBe('UNSUPPORTED_SCHEMA_VERSION');
      expect((err as BackupValidationError).message).toBe(
        'Update the app to import this backup.'
      );
    }
  });

  it('supports v1 legacy exports and deduplicates reminders & claims', () => {
    const v1Payload = {
      exportedAt: '2026-12-01T10:00:00.000Z',
      app: 'AssetVault',
      version: 1,
      assets: [
        {
          id: 'ast-1',
          name: 'LG AC',
          category: 'appliances',
          documents: [
            { id: 'doc-1', assetId: 'ast-1', type: 'invoice', fileUri: 'documents/doc-1.jpg' },
          ],
          reminders: [
            { id: 'rem-1', assetId: 'ast-1', title: 'Filter Clean', dueDate: '2027-05-01' },
          ],
        },
      ],
      reminders: [
        { id: 'rem-1', assetId: 'ast-1', title: 'Filter Clean', dueDate: '2027-05-01' },
        { id: 'rem-2', assetId: 'ast-1', title: 'Warranty', dueDate: '2027-06-01' },
      ],
      warrantyClaims: [
        { id: 'clm-1', assetId: 'ast-1', issueDescription: 'Cooling issue' },
        { id: 'clm-1', assetId: 'ast-1', issueDescription: 'Cooling issue' },
      ],
    };

    const parsed = parseAndValidateBackupPayload(JSON.stringify(v1Payload));
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.counts.assets).toBe(1);
    expect(parsed.counts.documents).toBe(1);
    expect(parsed.counts.reminders).toBe(2);
    expect(parsed.counts.claims).toBe(1);
  });

  it('validates referenced documents/media in zip and reports missing ones', () => {
    const backup = parseAndValidateBackupPayload(
      JSON.stringify({
        appName: 'AssetVault',
        schemaVersion: 2,
        assets: [
          {
            id: 'ast-1',
            name: 'Washer',
            photos: ['media/photo_ast-1_0.jpg'],
            documents: [{ id: 'doc-1', type: 'invoice', fileUri: 'documents/doc-1.pdf' }],
          },
        ],
        reminders: [],
        warrantyClaims: [],
      })
    );

    const incomplete = new Set(['assetvault-backup.json', 'documents/doc-1.pdf']);
    expect(() => validateReferencedFilesInZip(backup, incomplete)).toThrow(
      BackupValidationError
    );

    const complete = new Set([
      'assetvault-backup.json',
      'documents/doc-1.pdf',
      'media/photo_ast-1_0.jpg',
    ]);
    const res = validateReferencedFilesInZip(backup, complete);
    expect(res.entriesToExtract.size).toBe(2);
    expect(res.docEntryByDocId.get('doc-1')).toBe('documents/doc-1.pdf');
  });

  it('resolves legacy v1 document paths and rewrites paths to new local paths', () => {
    const entries = new Set(['documents/doc-1.jpg']);
    const resolved = resolveZipEntryForDocument(
      { id: 'doc-1', fileUri: 'file:///old-phone/files/documents/doc-1.jpg' },
      entries
    );
    expect(resolved).toBe('documents/doc-1.jpg');

    const map = new Map([['documents/doc-1.jpg', 'documents/doc-new-99.jpg']]);
    expect(
      rewriteBackupPath('file:///old-phone/files/documents/doc-1.jpg', map, resolved)
    ).toBe('documents/doc-new-99.jpg');
  });

  it('detects past-due reminders and preserves snoozed/completed statuses', () => {
    const ref = new Date('2026-12-10T10:00:00Z');
    expect(isReminderPastDue('2026-12-01', ref)).toBe(true);
    expect(isReminderPastDue('2026-12-25', ref)).toBe(false);
    expect(normalizeImportedReminderStatus('upcoming')).toBe('upcoming');
    expect(normalizeImportedReminderStatus('snoozed')).toBe('snoozed');
    expect(normalizeImportedReminderStatus('completed')).toBe('completed');
  });

  it('plans MERGE by keeping newer updatedAt and skipping older/same records', () => {
    const backup = parseAndValidateBackupPayload(
      JSON.stringify({
        appName: 'AssetVault',
        schemaVersion: 2,
        assets: [
          { id: 'ast-new', name: 'New', updatedAt: '2026-12-10T10:00:00Z' },
          { id: 'ast-newer', name: 'Updated', updatedAt: '2026-12-10T12:00:00Z' },
          { id: 'ast-older', name: 'Old', updatedAt: '2026-12-01T10:00:00Z' },
        ],
        reminders: [
          { id: 'rem-existing', assetId: 'ast-older', title: 'Existing', dueDate: '2027-01-01' },
          { id: 'rem-new', assetId: 'ast-new', title: 'New Rem', dueDate: '2027-01-01' },
        ],
        warrantyClaims: [],
      })
    );

    const existingAssets = new Map([
      ['ast-newer', '2026-12-09T10:00:00Z'],
      ['ast-older', '2026-12-05T10:00:00Z'],
    ]);
    const existingReminders = new Set(['rem-existing']);

    const plan = planMergeDecisions(backup, existingAssets, existingReminders, new Map());
    expect(plan.assetsToInsert.map((a) => a.id)).toEqual(['ast-new']);
    expect(plan.assetsToUpdate.map((a) => a.id)).toEqual(['ast-newer']);
    expect(plan.remindersToInsert.map((r) => r.id)).toEqual(['rem-new']);
    expect(plan.summary).toEqual({ added: 2, updated: 1, skipped: 2 });
  });
});
