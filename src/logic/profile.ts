export const MAX_DISPLAY_NAME_LENGTH = 40;

export type TimeOfDayPeriod = 'morning' | 'afternoon' | 'evening';

/**
 * Trims, strips control characters, collapses repeated spaces, and caps to 40 characters.
 * Returns null if the resulting name is empty.
 */
export function sanitizeDisplayName(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Returns time-of-day period for greeting ("morning" < 12, "afternoon" < 17, else "evening").
 */
export function getTimeOfDayGreetingPeriod(date: Date = new Date()): TimeOfDayPeriod {
  const hour = date.getHours();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

/**
 * Returns the sanitized backup display name ONLY if the current device has no display name set.
 * Never overwrites an existing name silently.
 */
export function resolveImportedDisplayName(
  currentDisplayName?: string | null,
  backupDisplayName?: string | null
): string | null {
  const current = sanitizeDisplayName(currentDisplayName);
  if (current) return null;
  return sanitizeDisplayName(backupDisplayName);
}
