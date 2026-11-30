import { getDb } from './client';
import type { MaintenanceTask, ServiceHistoryEntry } from '../types/models';

function parseJsonArray(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const maintenanceRepository = {
  async getForAsset(assetId: string): Promise<MaintenanceTask[]> {
    const db = getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM maintenance_tasks WHERE assetId = ? ORDER BY nextDueDate ASC',
      [assetId]
    );
    return rows.map((r) => ({
      id: r.id as string,
      assetId: (r.assetId as string) || assetId,
      title: r.title as string,
      frequencyMonths: Number(r.frequencyMonths),
      lastDoneDate: (r.lastDoneDate as string) || undefined,
      nextDueDate: r.nextDueDate as string,
      isSuggestion: Boolean(r.isSuggestion),
      reminderId: (r.reminderId as string) || undefined,
    }));
  },

  async insert(task: MaintenanceTask & { assetId: string }): Promise<void> {
    const db = getDb();
    await db.runAsync(
      `INSERT INTO maintenance_tasks (id, assetId, title, frequencyMonths, lastDoneDate, nextDueDate, isSuggestion, reminderId)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.assetId,
        task.title,
        task.frequencyMonths,
        task.lastDoneDate ?? null,
        task.nextDueDate,
        task.isSuggestion ? 1 : 0,
        task.reminderId ?? null,
      ]
    );
  },

  async update(task: MaintenanceTask): Promise<void> {
    const db = getDb();
    await db.runAsync(
      `UPDATE maintenance_tasks
       SET title = ?, frequencyMonths = ?, lastDoneDate = ?, nextDueDate = ?, reminderId = ?
       WHERE id = ?`,
      [
        task.title,
        task.frequencyMonths,
        task.lastDoneDate ?? null,
        task.nextDueDate,
        task.reminderId ?? null,
        task.id,
      ]
    );
  },

  async delete(id: string): Promise<void> {
    const db = getDb();
    await db.runAsync('DELETE FROM maintenance_tasks WHERE id = ?', [id]);
  },
};

export const serviceHistoryRepository = {
  async getForAsset(assetId: string): Promise<ServiceHistoryEntry[]> {
    const db = getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM service_history WHERE assetId = ? ORDER BY date DESC',
      [assetId]
    );
    return rows.map((r) => ({
      id: r.id as string,
      assetId: (r.assetId as string) || assetId,
      taskId: (r.taskId as string) || undefined,
      date: r.date as string,
      serviceProvider: r.serviceProvider as string,
      technicianName: (r.technicianName as string) || undefined,
      cost: Number(r.cost) || 0,
      workPerformed: r.workPerformed as string,
      partsReplaced: (r.partsReplaced as string) || undefined,
      invoiceDocumentId: (r.invoiceDocumentId as string) || undefined,
      beforePhotos: parseJsonArray(r.beforePhotos),
      afterPhotos: parseJsonArray(r.afterPhotos),
    }));
  },

  async insert(entry: ServiceHistoryEntry & { assetId: string }): Promise<void> {
    const db = getDb();
    await db.runAsync(
      `INSERT INTO service_history (id, assetId, taskId, date, serviceProvider, technicianName, cost, workPerformed, partsReplaced, invoiceDocumentId, beforePhotos, afterPhotos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.assetId,
        entry.taskId ?? null,
        entry.date,
        entry.serviceProvider,
        entry.technicianName ?? null,
        entry.cost || 0,
        entry.workPerformed,
        entry.partsReplaced ?? null,
        entry.invoiceDocumentId ?? null,
        JSON.stringify(entry.beforePhotos || []),
        JSON.stringify(entry.afterPhotos || []),
      ]
    );
  },

  async delete(id: string): Promise<void> {
    const db = getDb();
    await db.runAsync('DELETE FROM service_history WHERE id = ?', [id]);
  },
};
