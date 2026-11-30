import {
  DEFAULT_FILTER_STATE,
  computeAssetTags,
  countActiveFilters,
  filterAndSortAssets,
  getAvailableFilterOptions,
  matchAssetQuery,
} from '../../src/logic/search';
import type { Asset } from '../../src/types/models';

const REF_DATE = new Date('2026-06-01T00:00:00Z');

const sampleAssets: Asset[] = [
  {
    id: 'a1',
    name: 'LG Split AC',
    category: 'homeAppliance',
    brand: 'LG',
    modelNumber: 'TS-Q19YNZE',
    serialNumber: 'SN-AC-9981',
    purchaseDate: '2026-01-10',
    purchasePrice: 42990,
    location: 'Master Bedroom',
    warrantyStartDate: '2026-01-10',
    warrantyDurationMonths: 24,
    warrantyEndDate: '2028-01-09',
    notes: 'Installed on east wall',
    photos: [],
    documents: [
      {
        id: 'd1',
        type: 'invoice',
        fileUri: 'file:///inv.jpg',
        extractedText: 'Croma Tax Invoice GSTIN 27AAACI1234F1Z5 Compressor 10yr',
        addedAt: '2026-01-10T10:00:00Z',
      },
    ],
    maintenanceTasks: [
      {
        id: 'm1',
        title: 'Filter cleaning',
        frequencyMonths: 3,
        nextDueDate: '2026-05-15', // Overdue relative to 2026-06-01
        isSuggestion: true,
      },
    ],
    serviceHistory: [],
    reminders: [],
    createdAt: '2026-01-10T10:00:00Z',
    updatedAt: '2026-01-10T10:00:00Z',
  },
  {
    id: 'a2',
    name: 'Kent RO Water Purifier',
    category: 'homeAppliance',
    brand: 'Kent',
    modelNumber: 'GRAND-PLUS',
    serialNumber: 'KT-5544',
    purchaseDate: '2025-07-01',
    purchasePrice: 16500,
    location: 'Kitchen',
    warrantyStartDate: '2025-07-01',
    warrantyEndDate: '2026-06-30', // Expiring soon (29 days from 2026-06-01)
    photos: [],
    documents: [], // Receipt missing!
    maintenanceTasks: [],
    serviceHistory: [],
    reminders: [],
    createdAt: '2025-07-01T10:00:00Z',
    updatedAt: '2025-07-01T10:00:00Z',
  },
  {
    id: 'a3',
    name: 'Honda City ZX',
    category: 'vehicle',
    brand: 'Honda',
    modelNumber: 'ZX-CVT',
    serialNumber: 'TN 09 AB 4321',
    purchaseDate: '2024-03-15',
    purchasePrice: 1450000,
    location: 'Garage',
    warrantyStartDate: '2024-03-15',
    warrantyEndDate: '2026-03-14', // Expired
    photos: [],
    documents: [
      {
        id: 'd2',
        type: 'registrationCertificate',
        fileUri: 'file:///rc.jpg',
        extractedText: 'Chassis No MAKGM6540RN102938 Fuel Petrol',
        addedAt: '2024-03-15T10:00:00Z',
      },
    ],
    maintenanceTasks: [],
    serviceHistory: [],
    reminders: [],
    createdAt: '2024-03-15T10:00:00Z',
    updatedAt: '2024-03-15T10:00:00Z',
  },
  {
    id: 'a4',
    name: 'MacBook Pro 14',
    category: 'electronics',
    brand: 'Apple',
    modelNumber: 'M3-PRO',
    purchaseDate: '2026-02-01',
    purchasePrice: 169900,
    location: 'Home Office',
    photos: [],
    documents: [
      {
        id: 'd3',
        type: 'invoice',
        fileUri: 'file:///mbp.pdf',
        addedAt: '2026-02-01T10:00:00Z',
      },
    ],
    maintenanceTasks: [],
    serviceHistory: [],
    reminders: [],
    createdAt: '2026-02-01T10:00:00Z',
    updatedAt: '2026-02-01T10:00:00Z',
  },
];

describe('Offline Search, Filters, Tags & Sorting', () => {
  describe('matchAssetQuery', () => {
    it('matches across name, brand, model, serial, notes, and OCR text and reports matched fields', () => {
      expect(matchAssetQuery(sampleAssets[0], 'SN-AC-9981')).toEqual(['serialNumber']);
      expect(matchAssetQuery(sampleAssets[0], 'east wall')).toEqual(['notes']);
      expect(matchAssetQuery(sampleAssets[0], '27AAACI1234F1Z5')).toEqual(['ocrText']);
      expect(matchAssetQuery(sampleAssets[2], 'MAKGM6540RN102938')).toEqual(['ocrText']);
      expect(matchAssetQuery(sampleAssets[1], 'Kent')).toEqual(['name', 'brand']);
    });
  });

  describe('computeAssetTags', () => {
    it('computes expected tags for assets', () => {
      const acTags = computeAssetTags(sampleAssets[0], REF_DATE);
      expect(acTags).toContain('underWarranty');
      expect(acTags).toContain('needsService');
      expect(acTags).toContain('highValue');
      expect(acTags).not.toContain('receiptMissing');

      const roTags = computeAssetTags(sampleAssets[1], REF_DATE);
      expect(roTags).toContain('kitchen');
      expect(roTags).toContain('receiptMissing');
      expect(roTags).toContain('underWarranty');

      const carTags = computeAssetTags(sampleAssets[2], REF_DATE);
      expect(carTags).toContain('vehicle');
      expect(carTags).toContain('importantDocument');
      expect(carTags).toContain('receiptMissing'); // Only RC attached, no invoice

      const laptopTags = computeAssetTags(sampleAssets[3], REF_DATE);
      expect(laptopTags).toContain('office');
      expect(laptopTags).toContain('highValue');
    });
  });

  describe('filterAndSortAssets', () => {
    it('filters by vehicle vs household', () => {
      const vehicles = filterAndSortAssets(
        sampleAssets,
        '',
        { ...DEFAULT_FILTER_STATE, assetGroup: 'vehicle' },
        'recent',
        REF_DATE
      );
      expect(vehicles.map((r) => r.asset.id)).toEqual(['a3']);

      const household = filterAndSortAssets(
        sampleAssets,
        '',
        { ...DEFAULT_FILTER_STATE, assetGroup: 'household' },
        'recent',
        REF_DATE
      );
      expect(household).toHaveLength(3);
    });

    it('filters by documents available vs missing and overdue maintenance', () => {
      const missingDocs = filterAndSortAssets(
        sampleAssets,
        '',
        { ...DEFAULT_FILTER_STATE, documentsFilter: 'missing' },
        'recent',
        REF_DATE
      );
      expect(missingDocs.map((r) => r.asset.id)).toEqual(['a2']);

      const overdue = filterAndSortAssets(
        sampleAssets,
        '',
        { ...DEFAULT_FILTER_STATE, overdueMaintenance: true },
        'recent',
        REF_DATE
      );
      expect(overdue.map((r) => r.asset.id)).toEqual(['a1']);
    });

    it('filters by expiry date range and purchase year', () => {
      const exp30 = filterAndSortAssets(
        sampleAssets,
        '',
        { ...DEFAULT_FILTER_STATE, expiryRange: 'within30Days' },
        'recent',
        REF_DATE
      );
      expect(exp30.map((r) => r.asset.id)).toEqual(['a2']);

      const year2026 = filterAndSortAssets(
        sampleAssets,
        '',
        { ...DEFAULT_FILTER_STATE, purchaseYear: '2026' },
        'recent',
        REF_DATE
      );
      expect(year2026.map((r) => r.asset.id)).toEqual(['a4', 'a1']);
    });

    it('sorts by name, price, expiry, and recently added', () => {
      const byName = filterAndSortAssets(sampleAssets, '', DEFAULT_FILTER_STATE, 'name', REF_DATE);
      expect(byName.map((r) => r.asset.name)).toEqual([
        'Honda City ZX',
        'Kent RO Water Purifier',
        'LG Split AC',
        'MacBook Pro 14',
      ]);

      const byPriceDesc = filterAndSortAssets(
        sampleAssets,
        '',
        DEFAULT_FILTER_STATE,
        'priceDesc',
        REF_DATE
      );
      expect(byPriceDesc.map((r) => r.asset.id)).toEqual(['a3', 'a4', 'a1', 'a2']);

      const byExpiry = filterAndSortAssets(
        sampleAssets,
        '',
        DEFAULT_FILTER_STATE,
        'expiry',
        REF_DATE
      );
      expect(byExpiry.map((r) => r.asset.id)).toEqual(['a3', 'a2', 'a1', 'a4']);
    });
  });

  describe('getAvailableFilterOptions & countActiveFilters', () => {
    it('extracts unique brands, locations, and purchase years', () => {
      const opts = getAvailableFilterOptions(sampleAssets);
      expect(opts.brands).toEqual(['Apple', 'Honda', 'Kent', 'LG']);
      expect(opts.locations).toEqual(['Garage', 'Home Office', 'Kitchen', 'Master Bedroom']);
      expect(opts.purchaseYears).toEqual(['2026', '2025', '2024']);
    });

    it('counts active filters accurately', () => {
      expect(countActiveFilters(DEFAULT_FILTER_STATE)).toBe(0);
      expect(
        countActiveFilters({
          ...DEFAULT_FILTER_STATE,
          category: 'vehicle',
          overdueMaintenance: true,
          tags: ['highValue', 'vehicle'],
        })
      ).toBe(4);
    });
  });
});
