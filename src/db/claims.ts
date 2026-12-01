import { getDb } from './client';
import type { WarrantyClaim, WarrantyClaimStatus } from '../types/models';

function parseMediaUris(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rowToClaim(r: Record<string, unknown>): WarrantyClaim {
  return {
    id: r.id as string,
    assetId: r.assetId as string,
    status: (r.status as WarrantyClaimStatus) || 'draft',
    issueDescription: (r.issueDescription as string) || '',
    mediaUris: parseMediaUris(r.mediaUris),
    packetUri: (r.packetUri as string) || undefined,
    notes: (r.notes as string) || undefined,
    createdAt: r.createdAt as string,
    updatedAt: r.updatedAt as string,
  };
}

export const warrantyClaimRepository = {
  async getForAsset(assetId: string): Promise<WarrantyClaim[]> {
    const db = getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM warranty_claims WHERE assetId = ? ORDER BY createdAt DESC',
      [assetId]
    );
    return rows.map(rowToClaim);
  },

  async getById(id: string): Promise<WarrantyClaim | null> {
    const db = getDb();
    const row = await db.getFirstAsync<Record<string, unknown>>(
      'SELECT * FROM warranty_claims WHERE id = ?',
      [id]
    );
    return row ? rowToClaim(row) : null;
  },

  async insert(claim: WarrantyClaim): Promise<void> {
    const db = getDb();
    await db.runAsync(
      `INSERT INTO warranty_claims (id, assetId, status, issueDescription, mediaUris, packetUri, notes, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        claim.id,
        claim.assetId,
        claim.status,
        claim.issueDescription,
        JSON.stringify(claim.mediaUris || []),
        claim.packetUri ?? null,
        claim.notes ?? null,
        claim.createdAt,
        claim.updatedAt,
      ]
    );
  },

  async update(claim: WarrantyClaim): Promise<void> {
    const db = getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE warranty_claims
       SET status = ?, issueDescription = ?, mediaUris = ?, packetUri = ?, notes = ?, updatedAt = ?
       WHERE id = ?`,
      [
        claim.status,
        claim.issueDescription,
        JSON.stringify(claim.mediaUris || []),
        claim.packetUri ?? null,
        claim.notes ?? null,
        now,
        claim.id,
      ]
    );
  },

  async delete(id: string): Promise<void> {
    const db = getDb();
    await db.runAsync('DELETE FROM warranty_claims WHERE id = ?', [id]);
  },
};
