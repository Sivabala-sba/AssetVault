import { parseISO, isValid, addMonths, format } from 'date-fns';
import type { Asset, MaintenanceTask, ServiceHistoryEntry } from '../types/models';

export interface MaintenanceSuggestion {
  key: string;
  assetTypeLabel: string;
  title: string;
  frequencyMonths: number;
  description: string;
}

/**
 * Calculates the next service date from a service date and frequency in months.
 * Example: 2026-08-15 + 6 months -> 2027-02-15.
 * Returns null if date is invalid or frequencyMonths <= 0.
 */
export function calculateNextServiceDate(
  lastServiceDate?: string | null,
  frequencyMonths?: number | null
): string | null {
  if (!lastServiceDate || frequencyMonths === undefined || frequencyMonths === null) {
    return null;
  }

  const freq = Number(frequencyMonths);
  if (isNaN(freq) || freq <= 0 || !Number.isInteger(freq)) {
    return null;
  }

  const parsed = parseISO(lastServiceDate.trim());
  if (!isValid(parsed)) {
    return null;
  }

  const next = addMonths(parsed, freq);
  return format(next, 'yyyy-MM-dd');
}

/**
 * Calculates total maintenance spending for an asset from its service history.
 */
export function calculateTotalMaintenanceSpending(
  serviceHistory: ServiceHistoryEntry[] = []
): number {
  return serviceHistory.reduce((sum, entry) => {
    const cost = Number(entry.cost);
    return sum + (isNaN(cost) || cost < 0 ? 0 : cost);
  }, 0);
}

// ── Category / Appliance Maintenance Suggestions ─────────────────────────────

const SUGGESTION_CATALOG: Record<string, MaintenanceSuggestion[]> = {
  airConditioner: [
    {
      key: 'ac_filter_cleaning',
      assetTypeLabel: 'Air Conditioner',
      title: 'Filter cleaning',
      frequencyMonths: 3,
      description: 'Clean indoor unit dust filters for better cooling and airflow.',
    },
    {
      key: 'ac_seasonal_service',
      assetTypeLabel: 'Air Conditioner',
      title: 'Seasonal service',
      frequencyMonths: 6,
      description: 'Deep coil cleaning, drain check, and refrigerant pressure check.',
    },
  ],
  waterPurifier: [
    {
      key: 'wp_filter_membrane',
      assetTypeLabel: 'Water Purifier',
      title: 'Filter and membrane replacement',
      frequencyMonths: 6,
      description: 'Inspect sediment/carbon filters and RO/UV membrane health.',
    },
  ],
  washingMachine: [
    {
      key: 'wm_drum_cleaning',
      assetTypeLabel: 'Washing Machine',
      title: 'Drum cleaning and inspection',
      frequencyMonths: 6,
      description: 'Run tub-clean cycle and inspect inlet/drain filters and hoses.',
    },
  ],
  car: [
    {
      key: 'car_oil_change',
      assetTypeLabel: 'Car',
      title: 'Oil change',
      frequencyMonths: 6,
      description: 'Engine oil and oil filter check/replacement.',
    },
    {
      key: 'car_insurance',
      assetTypeLabel: 'Car',
      title: 'Insurance renewal',
      frequencyMonths: 12,
      description: 'Review and renew motor insurance policy before expiry.',
    },
    {
      key: 'car_puc',
      assetTypeLabel: 'Car',
      title: 'Pollution certificate (PUC)',
      frequencyMonths: 6,
      description: 'Renew emission / Pollution Under Control (PUC) certificate.',
    },
    {
      key: 'car_periodic_service',
      assetTypeLabel: 'Car',
      title: 'Periodic service',
      frequencyMonths: 12,
      description: 'Comprehensive brake, fluid, tyre, and suspension inspection.',
    },
  ],
  laptop: [
    {
      key: 'laptop_backup',
      assetTypeLabel: 'Laptop',
      title: 'Data backup',
      frequencyMonths: 3,
      description: 'Back up important files to external drive or cloud storage.',
    },
    {
      key: 'laptop_battery_health',
      assetTypeLabel: 'Laptop',
      title: 'Battery health check',
      frequencyMonths: 6,
      description: 'Check battery cycle count, thermal vents, and adapter condition.',
    },
  ],
  inverter: [
    {
      key: 'inverter_battery_inspection',
      assetTypeLabel: 'Inverter',
      title: 'Battery inspection',
      frequencyMonths: 6,
      description: 'Check battery terminals for corrosion and test backup load.',
    },
    {
      key: 'inverter_water_level',
      assetTypeLabel: 'Inverter',
      title: 'Water-level check',
      frequencyMonths: 3,
      description: 'Inspect tubular battery distilled water levels and top up if low.',
    },
  ],
};

/**
 * Returns suggested maintenance tasks for an asset based on its name and category,
 * excluding any tasks already added to the asset or skipped by the user.
 */
export function getMaintenanceSuggestionsForAsset(
  asset: Partial<Asset>,
  skippedKeys: string[] = []
): MaintenanceSuggestion[] {
  const text = `${asset.name || ''} ${asset.modelNumber || ''} ${asset.notes || ''}`.toLowerCase();
  const existingTitles = new Set(
    (asset.maintenanceTasks || []).map((t) => t.title.trim().toLowerCase())
  );
  const skippedSet = new Set(skippedKeys);

  let matchedGroup: string | null = null;

  if (/\b(ac|a\/c|air\s*conditioner|split\s*ac|window\s*ac|inverter\s*ac)\b/.test(text)) {
    matchedGroup = 'airConditioner';
  } else if (/\b(water\s*purifier|purifier|ro\s*system|aquaguard|kent)\b/.test(text)) {
    matchedGroup = 'waterPurifier';
  } else if (/\b(washing\s*machine|washer|front\s*load|top\s*load)\b/.test(text)) {
    matchedGroup = 'washingMachine';
  } else if (
    asset.category === 'vehicle' ||
    /\b(car|suv|sedan|hatchback|honda\s*city|swift|creta|nexon)\b/.test(text)
  ) {
    matchedGroup = 'car';
  } else if (/\b(laptop|macbook|notebook|thinkpad|chromebook)\b/.test(text)) {
    matchedGroup = 'laptop';
  } else if (/\b(inverter|ups|tubular\s*battery)\b/.test(text)) {
    matchedGroup = 'inverter';
  }

  if (!matchedGroup) {
    return [];
  }

  const candidates = SUGGESTION_CATALOG[matchedGroup] || [];
  return candidates.filter(
    (s) => !skippedSet.has(s.key) && !existingTitles.has(s.title.toLowerCase())
  );
}

/**
 * Computes updated task dates when a service is logged for a task.
 */
export function applyServiceToTask(
  task: MaintenanceTask,
  serviceDate: string
): MaintenanceTask {
  const nextDueDate =
    calculateNextServiceDate(serviceDate, task.frequencyMonths) || task.nextDueDate;
  return {
    ...task,
    lastDoneDate: serviceDate,
    nextDueDate,
  };
}
