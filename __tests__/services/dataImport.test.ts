import { getDb } from '../../src/db/client';
import { assetRepository } from '../../src/db/assets';
import type { Asset } from '../../src/types/models';

describe('Database transaction rollback safety', () => {
  const baseAsset: Asset = {
    id: 'ast-tx-1',
    name: 'Existing TV',
    category: 'electronics',
    photos: [],
    documents: [],
    maintenanceTasks: [],
    serviceHistory: [],
    reminders: [],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  beforeEach(async () => {
    await assetRepository.deleteAll();
    await assetRepository.insert(baseAsset);
  });

  it('rolls back all changes if a transaction fails halfway', async () => {
    const db = getDb();

    await expect(
      db.withTransaction(async () => {
        await db.execAsync('DELETE FROM assets;');
        throw new Error('Simulated mid-import failure');
      })
    ).rejects.toThrow('Simulated mid-import failure');

    const assetsAfter = await assetRepository.getAll();
    expect(assetsAfter).toHaveLength(1);
    expect(assetsAfter[0].id).toBe('ast-tx-1');
    expect(assetsAfter[0].name).toBe('Existing TV');
  });
});
