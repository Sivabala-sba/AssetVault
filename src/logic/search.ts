import { parseISO, isValid, differenceInDays, format } from 'date-fns';
import { getWarrantyInfo } from './warranty';
import type { Asset, AssetCategory, WarrantyStatus } from '../types/models';

export type SearchMatchField =
  | 'name'
  | 'brand'
  | 'modelNumber'
  | 'serialNumber'
  | 'notes'
  | 'ocrText';

export type AssetTag =
  | 'underWarranty'
  | 'needsService'
  | 'highValue'
  | 'vehicle'
  | 'kitchen'
  | 'office'
  | 'importantDocument'
  | 'receiptMissing';

export type ExpiryDateRange =
  | 'all'
  | 'expired'
  | 'within30Days'
  | 'within60Days'
  | 'within90Days'
  | 'within1Year';

export type AssetGroupFilter = 'all' | 'vehicle' | 'household';
export type DocumentsAvailabilityFilter = 'all' | 'available' | 'missing';
export type AssetSortOption = 'recent' | 'expiry' | 'name' | 'priceDesc' | 'priceAsc';

export interface AssetFilterState {
  category?: AssetCategory;
  brand?: string;
  location?: string;
  warrantyStatus?: WarrantyStatus;
  expiryRange: ExpiryDateRange;
  purchaseYear?: string;
  assetGroup: AssetGroupFilter;
  documentsFilter: DocumentsAvailabilityFilter;
  overdueMaintenance: boolean;
  tags: AssetTag[];
}

export const DEFAULT_FILTER_STATE: AssetFilterState = {
  category: undefined,
  brand: undefined,
  location: undefined,
  warrantyStatus: undefined,
  expiryRange: 'all',
  purchaseYear: undefined,
  assetGroup: 'all',
  documentsFilter: 'all',
  overdueMaintenance: false,
  tags: [],
};

export const HIGH_VALUE_THRESHOLD_INR = 25000;

export interface AssetSearchResult {
  asset: Asset;
  matchedFields: SearchMatchField[];
  tags: AssetTag[];
  effectiveEndDate?: string;
}

export const ALL_ASSET_TAGS: AssetTag[] = [
  'underWarranty',
  'needsService',
  'highValue',
  'vehicle',
  'kitchen',
  'office',
  'importantDocument',
  'receiptMissing',
];

// ── Tag Computation ──────────────────────────────────────────────────────────

export function hasOverdueMaintenance(
  asset: Asset,
  referenceDate: Date = new Date()
): boolean {
  const todayStr = format(referenceDate, 'yyyy-MM-dd');
  return (asset.maintenanceTasks || []).some(
    (task) => Boolean(task.nextDueDate) && task.nextDueDate < todayStr
  );
}

export function needsServiceSoon(
  asset: Asset,
  referenceDate: Date = new Date(),
  withinDays: number = 14
): boolean {
  return (asset.maintenanceTasks || []).some((task) => {
    if (!task.nextDueDate) return false;
    const due = parseISO(task.nextDueDate);
    if (!isValid(due)) return false;
    const diff = differenceInDays(due, referenceDate);
    return diff <= withinDays;
  });
}

export function computeAssetTags(
  asset: Asset,
  referenceDate: Date = new Date()
): AssetTag[] {
  const tags: AssetTag[] = [];
  const warranty = getWarrantyInfo(asset, 60, referenceDate);

  if (warranty.status === 'active' || warranty.status === 'expiringSoon') {
    tags.push('underWarranty');
  }

  if (needsServiceSoon(asset, referenceDate, 14)) {
    tags.push('needsService');
  }

  if (asset.purchasePrice !== undefined && asset.purchasePrice >= HIGH_VALUE_THRESHOLD_INR) {
    tags.push('highValue');
  }

  if (asset.category === 'vehicle') {
    tags.push('vehicle');
  }

  const locLower = (asset.location || '').toLowerCase();
  if (locLower.includes('kitchen')) {
    tags.push('kitchen');
  }
  if (locLower.includes('office')) {
    tags.push('office');
  }

  const hasImportantDoc =
    asset.category === 'importantDocument' ||
    (asset.documents || []).some(
      (d) =>
        d.type === 'insurance' ||
        d.type === 'registrationCertificate' ||
        d.type === 'warrantyCard'
    );
  if (hasImportantDoc) {
    tags.push('importantDocument');
  }

  const hasInvoice = (asset.documents || []).some((d) => d.type === 'invoice');
  if (!hasInvoice) {
    tags.push('receiptMissing');
  }

  return tags;
}

// ── Offline Search ───────────────────────────────────────────────────────────

export function matchAssetQuery(
  asset: Asset,
  query: string
): SearchMatchField[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const matched: SearchMatchField[] = [];

  if (asset.name?.toLowerCase().includes(q)) {
    matched.push('name');
  }
  if (asset.brand?.toLowerCase().includes(q)) {
    matched.push('brand');
  }
  if (asset.modelNumber?.toLowerCase().includes(q)) {
    matched.push('modelNumber');
  }
  if (asset.serialNumber?.toLowerCase().includes(q)) {
    matched.push('serialNumber');
  }
  if (asset.notes?.toLowerCase().includes(q)) {
    matched.push('notes');
  }
  if (
    (asset.documents || []).some((doc) =>
      doc.extractedText?.toLowerCase().includes(q)
    )
  ) {
    matched.push('ocrText');
  }

  return matched;
}

// ── Filtering ────────────────────────────────────────────────────────────────

function matchesExpiryRange(
  endDateStr: string | undefined,
  range: ExpiryDateRange,
  referenceDate: Date
): boolean {
  if (range === 'all') return true;
  if (!endDateStr) return false;

  const parsed = parseISO(endDateStr);
  if (!isValid(parsed)) return false;

  const daysLeft = differenceInDays(parsed, referenceDate);

  switch (range) {
    case 'expired':
      return daysLeft < 0;
    case 'within30Days':
      return daysLeft >= 0 && daysLeft <= 30;
    case 'within60Days':
      return daysLeft >= 0 && daysLeft <= 60;
    case 'within90Days':
      return daysLeft >= 0 && daysLeft <= 90;
    case 'within1Year':
      return daysLeft >= 0 && daysLeft <= 365;
    default:
      return true;
  }
}

export function matchesFilters(
  asset: Asset,
  filters: AssetFilterState,
  tags: AssetTag[],
  referenceDate: Date = new Date()
): boolean {
  if (filters.category && asset.category !== filters.category) {
    return false;
  }

  if (
    filters.brand &&
    (asset.brand || '').trim().toLowerCase() !== filters.brand.trim().toLowerCase()
  ) {
    return false;
  }

  if (
    filters.location &&
    (asset.location || '').trim().toLowerCase() !== filters.location.trim().toLowerCase()
  ) {
    return false;
  }

  const warrantyInfo = getWarrantyInfo(asset, 60, referenceDate);
  if (filters.warrantyStatus && warrantyInfo.status !== filters.warrantyStatus) {
    return false;
  }

  if (!matchesExpiryRange(warrantyInfo.endDate, filters.expiryRange, referenceDate)) {
    return false;
  }

  if (filters.purchaseYear) {
    if (!asset.purchaseDate || !asset.purchaseDate.startsWith(filters.purchaseYear)) {
      return false;
    }
  }

  if (filters.assetGroup === 'vehicle' && asset.category !== 'vehicle') {
    return false;
  }
  if (filters.assetGroup === 'household' && asset.category === 'vehicle') {
    return false;
  }

  const docCount = (asset.documents || []).length;
  if (filters.documentsFilter === 'available' && docCount === 0) {
    return false;
  }
  if (filters.documentsFilter === 'missing' && docCount > 0) {
    return false;
  }

  if (filters.overdueMaintenance && !hasOverdueMaintenance(asset, referenceDate)) {
    return false;
  }

  if (filters.tags.length > 0) {
    for (const reqTag of filters.tags) {
      if (!tags.includes(reqTag)) {
        return false;
      }
    }
  }

  return true;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

export function sortSearchResults(
  results: AssetSearchResult[],
  sortBy: AssetSortOption
): AssetSearchResult[] {
  const copy = [...results];

  copy.sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return a.asset.name.localeCompare(b.asset.name, undefined, {
          sensitivity: 'base',
        });

      case 'expiry': {
        const endA = a.effectiveEndDate;
        const endB = b.effectiveEndDate;
        if (!endA && !endB) return 0;
        if (!endA) return 1;
        if (!endB) return -1;
        return endA.localeCompare(endB);
      }

      case 'priceDesc': {
        const pA = a.asset.purchasePrice ?? -1;
        const pB = b.asset.purchasePrice ?? -1;
        return pB - pA;
      }

      case 'priceAsc': {
        const pA = a.asset.purchasePrice ?? Number.MAX_SAFE_INTEGER;
        const pB = b.asset.purchasePrice ?? Number.MAX_SAFE_INTEGER;
        return pA - pB;
      }

      case 'recent':
      default: {
        const dA = new Date(a.asset.createdAt || 0).getTime();
        const dB = new Date(b.asset.createdAt || 0).getTime();
        return dB - dA;
      }
    }
  });

  return copy;
}

// ── Combined Pipeline ────────────────────────────────────────────────────────

export function filterAndSortAssets(
  assets: Asset[],
  query: string,
  filters: AssetFilterState = DEFAULT_FILTER_STATE,
  sortBy: AssetSortOption = 'recent',
  referenceDate: Date = new Date()
): AssetSearchResult[] {
  const trimmedQuery = query.trim();
  const matchedResults: AssetSearchResult[] = [];

  for (const asset of assets) {
    const matchedFields = trimmedQuery ? matchAssetQuery(asset, trimmedQuery) : [];
    if (trimmedQuery && matchedFields.length === 0) {
      continue;
    }

    const tags = computeAssetTags(asset, referenceDate);
    if (!matchesFilters(asset, filters, tags, referenceDate)) {
      continue;
    }

    const warrantyInfo = getWarrantyInfo(asset, 60, referenceDate);
    matchedResults.push({
      asset,
      matchedFields,
      tags,
      effectiveEndDate: warrantyInfo.endDate,
    });
  }

  return sortSearchResults(matchedResults, sortBy);
}

// ── Dynamic Option Extractors & Filter Counter ───────────────────────────────

export function getAvailableFilterOptions(assets: Asset[]): {
  brands: string[];
  locations: string[];
  purchaseYears: string[];
} {
  const brandSet = new Set<string>();
  const locationSet = new Set<string>();
  const yearSet = new Set<string>();

  for (const asset of assets) {
    if (asset.brand?.trim()) brandSet.add(asset.brand.trim());
    if (asset.location?.trim()) locationSet.add(asset.location.trim());
    if (asset.purchaseDate && /^\d{4}/.test(asset.purchaseDate)) {
      yearSet.add(asset.purchaseDate.slice(0, 4));
    }
  }

  return {
    brands: Array.from(brandSet).sort((a, b) => a.localeCompare(b)),
    locations: Array.from(locationSet).sort((a, b) => a.localeCompare(b)),
    purchaseYears: Array.from(yearSet).sort((a, b) => b.localeCompare(a)),
  };
}

export function countActiveFilters(filters: AssetFilterState): number {
  let count = 0;
  if (filters.category) count++;
  if (filters.brand) count++;
  if (filters.location) count++;
  if (filters.warrantyStatus) count++;
  if (filters.expiryRange !== 'all') count++;
  if (filters.purchaseYear) count++;
  if (filters.assetGroup !== 'all') count++;
  if (filters.documentsFilter !== 'all') count++;
  if (filters.overdueMaintenance) count++;
  count += filters.tags.length;
  return count;
}
