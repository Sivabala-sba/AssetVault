import {
  calculateNextServiceDate,
  calculateTotalMaintenanceSpending,
  getMaintenanceSuggestionsForAsset,
  applyServiceToTask,
} from '../../src/logic/maintenance';
import type { Asset, MaintenanceTask, ServiceHistoryEntry } from '../../src/types/models';

describe('Maintenance Logic & Service History', () => {
  describe('calculateNextServiceDate', () => {
    it('calculates 15 Aug 2026 + 6 months as 15 Feb 2027', () => {
      expect(calculateNextServiceDate('2026-08-15', 6)).toBe('2027-02-15');
    });

    it('handles month-end dates cleanly (31 Jan + 1 month -> 28 Feb)', () => {
      expect(calculateNextServiceDate('2026-01-31', 1)).toBe('2026-02-28');
      // Leap year 2024
      expect(calculateNextServiceDate('2024-01-31', 1)).toBe('2024-02-29');
    });

    it('returns null for missing/invalid date or invalid frequency', () => {
      expect(calculateNextServiceDate(undefined, 6)).toBeNull();
      expect(calculateNextServiceDate('invalid', 6)).toBeNull();
      expect(calculateNextServiceDate('2026-08-15', 0)).toBeNull();
      expect(calculateNextServiceDate('2026-08-15', -3)).toBeNull();
    });
  });

  describe('getMaintenanceSuggestionsForAsset', () => {
    it('suggests filter cleaning and seasonal service for Air Conditioner', () => {
      const ac: Partial<Asset> = { name: 'LG Split AC', category: 'homeAppliance' };
      const sugs = getMaintenanceSuggestionsForAsset(ac);
      expect(sugs.map((s) => s.title)).toEqual(['Filter cleaning', 'Seasonal service']);
    });

    it('suggests filter and membrane replacement for Water Purifier', () => {
      const wp: Partial<Asset> = { name: 'Kent RO Water Purifier', category: 'homeAppliance' };
      const sugs = getMaintenanceSuggestionsForAsset(wp);
      expect(sugs.map((s) => s.title)).toEqual(['Filter and membrane replacement']);
    });

    it('suggests drum cleaning and inspection for Washing Machine', () => {
      const wm: Partial<Asset> = { name: 'Bosch Washing Machine', category: 'homeAppliance' };
      const sugs = getMaintenanceSuggestionsForAsset(wm);
      expect(sugs.map((s) => s.title)).toEqual(['Drum cleaning and inspection']);
    });

    it('suggests oil change, insurance, PUC, and periodic service for Car', () => {
      const car: Partial<Asset> = { name: 'Honda City', category: 'vehicle' };
      const sugs = getMaintenanceSuggestionsForAsset(car);
      expect(sugs.map((s) => s.title)).toEqual([
        'Oil change',
        'Insurance renewal',
        'Pollution certificate (PUC)',
        'Periodic service',
      ]);
    });

    it('suggests data backup and battery health check for Laptop', () => {
      const laptop: Partial<Asset> = { name: 'MacBook Pro Laptop', category: 'electronics' };
      const sugs = getMaintenanceSuggestionsForAsset(laptop);
      expect(sugs.map((s) => s.title)).toEqual(['Data backup', 'Battery health check']);
    });

    it('suggests battery inspection and water-level check for Inverter', () => {
      const inv: Partial<Asset> = { name: 'Luminous Inverter', category: 'homeEquipment' };
      const sugs = getMaintenanceSuggestionsForAsset(inv);
      expect(sugs.map((s) => s.title)).toEqual(['Battery inspection', 'Water-level check']);
    });

    it('filters out skipped suggestions and already-added tasks', () => {
      const ac: Partial<Asset> = {
        name: 'Daikin Split AC',
        category: 'homeAppliance',
        maintenanceTasks: [
          {
            id: 't1',
            title: 'Filter cleaning',
            frequencyMonths: 3,
            nextDueDate: '2026-11-01',
            isSuggestion: true,
          },
        ],
      };
      const sugs = getMaintenanceSuggestionsForAsset(ac, ['ac_seasonal_service']);
      expect(sugs).toHaveLength(0);
    });
  });

  describe('applyServiceToTask & calculateTotalMaintenanceSpending', () => {
    it('updates lastDoneDate and recalculates nextDueDate when a service is logged', () => {
      const task: MaintenanceTask = {
        id: 'mnt-1',
        title: 'Seasonal service',
        frequencyMonths: 6,
        lastDoneDate: '2026-02-15',
        nextDueDate: '2026-08-15',
        isSuggestion: true,
      };
      const updated = applyServiceToTask(task, '2026-08-15');
      expect(updated.lastDoneDate).toBe('2026-08-15');
      expect(updated.nextDueDate).toBe('2027-02-15');
    });

    it('sums total maintenance spending across service entries', () => {
      const entries: ServiceHistoryEntry[] = [
        {
          id: 's1',
          date: '2026-02-15',
          serviceProvider: 'LG Care',
          cost: 1200,
          workPerformed: 'Jet wash',
        },
        {
          id: 's2',
          date: '2026-08-15',
          serviceProvider: 'Urban Company',
          cost: 650,
          workPerformed: 'Filter clean',
        },
      ];
      expect(calculateTotalMaintenanceSpending(entries)).toBe(1850);
    });
  });
});
