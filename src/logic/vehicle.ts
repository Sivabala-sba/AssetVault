import { parseISO, isValid, differenceInDays, startOfDay, addMonths, format } from 'date-fns';
import type { Asset, ReminderType } from '../types/models';

export interface VehicleReminderSuggestion {
  key: string;
  title: string;
  description: string;
  reminderType: ReminderType;
  suggestedDueDate: string; // ISO yyyy-MM-dd
  repeatFrequency: 'monthly' | 'yearly' | 'none';
  alertOffsetsDays: number[];
}

export type ComplianceStatus = 'expired' | 'expiringSoon' | 'valid' | 'unknown';

export interface ComplianceInfo {
  status: ComplianceStatus;
  daysRemaining?: number;
}

/**
 * Computes compliance status for Insurance, PUC, or Registration/Fitness expiry dates.
 */
export function getComplianceStatus(
  expiryDate?: string | null,
  referenceDate: Date = new Date(),
  expiringSoonDays: number = 60
): ComplianceInfo {
  if (!expiryDate) {
    return { status: 'unknown' };
  }
  const parsed = parseISO(expiryDate.trim());
  if (!isValid(parsed)) {
    return { status: 'unknown' };
  }
  const today = startOfDay(referenceDate);
  const diff = differenceInDays(startOfDay(parsed), today);

  if (diff < 0) {
    return { status: 'expired', daysRemaining: diff };
  }
  if (diff <= expiringSoonDays) {
    return { status: 'expiringSoon', daysRemaining: diff };
  }
  return { status: 'valid', daysRemaining: diff };
}

/**
 * Returns vehicle reminder suggestions (Accept, Edit, or Skip) for a vehicle asset:
 * - Insurance renewal
 * - PUC renewal
 * - Registration / fitness renewal
 * - Periodic service
 * - Oil change
 * - Tyre replacement
 * - Battery replacement
 */
export function getVehicleReminderSuggestions(
  asset: Partial<Asset>,
  skippedKeys: string[] = [],
  referenceDate: Date = new Date()
): VehicleReminderSuggestion[] {
  if (asset.category !== 'vehicle') {
    return [];
  }

  const existingTitles = new Set(
    (asset.reminders || []).map((r) => r.title.trim().toLowerCase())
  );
  const skippedSet = new Set(skippedKeys);
  const baseDate =
    asset.purchaseDate && isValid(parseISO(asset.purchaseDate))
      ? parseISO(asset.purchaseDate)
      : referenceDate;

  const plusMonths = (m: number) => format(addMonths(baseDate, m), 'yyyy-MM-dd');
  const plusMonthsFromRef = (m: number) => format(addMonths(referenceDate, m), 'yyyy-MM-dd');

  const catalog: VehicleReminderSuggestion[] = [
    {
      key: 'veh_insurance_renewal',
      title: 'Insurance renewal',
      description: 'Renew motor insurance policy to stay covered and compliant.',
      reminderType: 'insuranceRenewal',
      suggestedDueDate: asset.insuranceExpiry || plusMonthsFromRef(12),
      repeatFrequency: 'yearly',
      alertOffsetsDays: [60, 30, 14, 3],
    },
    {
      key: 'veh_puc_renewal',
      title: 'PUC renewal',
      description: 'Renew Pollution Under Control (PUC) emission certificate.',
      reminderType: 'custom',
      suggestedDueDate: asset.pucExpiry || plusMonthsFromRef(6),
      repeatFrequency: 'none',
      alertOffsetsDays: [30, 14, 3],
    },
    {
      key: 'veh_registration_renewal',
      title: 'Registration / fitness renewal',
      description: 'Check RC / fitness certificate validity before expiry.',
      reminderType: 'custom',
      suggestedDueDate: asset.registrationExpiry || plusMonths(180),
      repeatFrequency: 'none',
      alertOffsetsDays: [60, 30, 14],
    },
    {
      key: 'veh_periodic_service',
      title: 'Periodic service',
      description: 'Scheduled vehicle inspection, brakes, fluids, and filter service.',
      reminderType: 'maintenanceDue',
      suggestedDueDate: plusMonthsFromRef(12),
      repeatFrequency: 'yearly',
      alertOffsetsDays: [14, 3],
    },
    {
      key: 'veh_oil_change',
      title: 'Oil change',
      description: 'Engine oil and oil filter replacement.',
      reminderType: 'maintenanceDue',
      suggestedDueDate: plusMonthsFromRef(6),
      repeatFrequency: 'none',
      alertOffsetsDays: [14, 3],
    },
    {
      key: 'veh_tyre_replacement',
      title: 'Tyre replacement',
      description: 'Inspect tread depth, alignment, and replace worn tyres.',
      reminderType: 'maintenanceDue',
      suggestedDueDate: plusMonthsFromRef(36),
      repeatFrequency: 'none',
      alertOffsetsDays: [30, 7],
    },
    {
      key: 'veh_battery_replacement',
      title: 'Battery replacement',
      description: 'Test vehicle battery voltage and replace if weak.',
      reminderType: 'maintenanceDue',
      suggestedDueDate: plusMonthsFromRef(36),
      repeatFrequency: 'none',
      alertOffsetsDays: [30, 7],
    },
  ];

  return catalog.filter((item) => {
    if (skippedSet.has(item.key)) return false;
    // Check if an existing reminder already matches (e.g. "Honda City - Insurance renewal" or "Insurance renewal")
    const titleLower = item.title.toLowerCase();
    for (const existing of existingTitles) {
      if (existing === titleLower || existing.endsWith(titleLower)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Returns the latest odometer reading in km, if any.
 */
export function getLatestOdometerReading(asset: Partial<Asset>): number | undefined {
  const readings = asset.odometerReadings || [];
  if (readings.length === 0) return undefined;
  const sorted = [...readings].sort((a, b) => b.date.localeCompare(a.date));
  return sorted[0]?.readingKm;
}
