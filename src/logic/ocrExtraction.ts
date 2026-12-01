import type { AssetCategory, DocumentType } from '../types/models';
import { maskSensitivePaymentDetails } from './privacy';

export type OcrDocumentClass =
  | 'receiptInvoice'
  | 'warrantyCard'
  | 'productLabel'
  | 'vehicleDocument'
  | 'serviceBill'
  | 'manual'
  | 'unknown';

export type ExtractionConfidence = 'high' | 'medium' | 'low';

export interface ExtractedField<T = string> {
  value: T | undefined;
  confidence: ExtractionConfidence;
  needsCheck: boolean;
  reason?: string;
}

export interface VehicleExtractedFields {
  registrationNumber: ExtractedField<string>;
  chassisNumber: ExtractedField<string>;
  engineNumber: ExtractedField<string>;
  fuelType: ExtractedField<string>;
  ownerName: ExtractedField<string>;
  validUpto: ExtractedField<string>; // ISO yyyy-MM-dd
  rtoOrInsurer: ExtractedField<string>;
  insuranceProvider: ExtractedField<string>;
  insurancePolicyNumber: ExtractedField<string>;
  insuranceExpiry: ExtractedField<string>;
  pucExpiry: ExtractedField<string>;
  registrationExpiry: ExtractedField<string>;
  odometerReading: ExtractedField<number>;
}

export interface OcrExtractionResult {
  documentClass: OcrDocumentClass;
  documentType: DocumentType;
  classificationConfidence: ExtractionConfidence;
  classificationReason: string;
  fullText: string;

  // Common & Appliance/Electronics fields
  productName: ExtractedField<string>;
  brand: ExtractedField<string>;
  categoryGuess: ExtractedField<AssetCategory>;
  modelNumber: ExtractedField<string>;
  serialNumber: ExtractedField<string>;
  imeiNumber: ExtractedField<string>;
  purchaseDate: ExtractedField<string>; // ISO yyyy-MM-dd
  purchasePrice: ExtractedField<number>;
  seller: ExtractedField<string>;
  invoiceNumber: ExtractedField<string>;
  gstin: ExtractedField<string>;
  warrantyDurationMonths: ExtractedField<number>;
  customerCareNumber: ExtractedField<string>;

  // Vehicle-specific fields
  vehicle: VehicleExtractedFields;
}

// ── Constants & Dictionaries ─────────────────────────────────────────────────

const KNOWN_BRANDS: string[] = [
  'LG',
  'Samsung',
  'Whirlpool',
  'Bosch',
  'IFB',
  'Daikin',
  'Voltas',
  'Blue Star',
  'Carrier',
  'Hitachi',
  'Haier',
  'Godrej',
  'Panasonic',
  'Sony',
  'Philips',
  'Bajaj',
  'Havells',
  'Crompton',
  'Prestige',
  'Kent',
  'Aquaguard',
  'Eureka Forbes',
  'Dyson',
  'Apple',
  'Dell',
  'HP',
  'Lenovo',
  'Asus',
  'Acer',
  'OnePlus',
  'Xiaomi',
  'Redmi',
  'Realme',
  'Vivo',
  'Oppo',
  'Nothing',
  'Google',
  'Canon',
  'Nikon',
  'Epson',
  'Brother',
  'Honda',
  'Hyundai',
  'Maruti Suzuki',
  'Maruti',
  'Tata',
  'Mahindra',
  'Kia',
  'Toyota',
  'Hero',
  'TVS',
  'Royal Enfield',
  'Suzuki',
  'Yamaha',
  'Ather',
  'Ola',
  'IKEA',
  'Makita',
  'DeWalt',
  'Stanley',
  'Black+Decker',
  'Mi',
];

const KNOWN_SELLERS: string[] = [
  'Croma',
  'Reliance Digital',
  'Vijay Sales',
  'Amazon',
  'Flipkart',
  'Tata Cliq',
  'Bajaj Electronics',
  'Girias',
  'Pai International',
  'Viveks',
  'Poorvika',
  'Sangeetha',
  'Sathya',
  'Vasanth & Co',
  'Apple Store',
  'Imagine',
  'Aptronix',
];

const KNOWN_INSURERS: string[] = [
  'ICICI Lombard',
  'HDFC ERGO',
  'Bajaj Allianz',
  'New India Assurance',
  'Tata AIG',
  'Acko',
  'Go Digit',
  'Digit',
  'SBI General',
  'Reliance General',
  'United India Insurance',
  'National Insurance',
  'Oriental Insurance',
  'Cholamandalam',
];

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

// ── Mapping helper ───────────────────────────────────────────────────────────

export function mapOcrClassToDocumentType(
  docClass: OcrDocumentClass,
  text: string = ''
): DocumentType {
  switch (docClass) {
    case 'receiptInvoice':
      return 'invoice';
    case 'warrantyCard':
      return 'warrantyCard';
    case 'productLabel':
      return 'productLabel';
    case 'vehicleDocument':
      if (/policy\s*no|insurance|premium|idv/i.test(text)) {
        return 'insurance';
      }
      return 'registrationCertificate';
    case 'serviceBill':
      return 'serviceReceipt';
    case 'manual':
      return 'manual';
    default:
      return 'other';
  }
}

export function mapDocumentTypeToOcrClass(docType?: DocumentType): OcrDocumentClass {
  switch (docType) {
    case 'invoice':
      return 'receiptInvoice';
    case 'warrantyCard':
      return 'warrantyCard';
    case 'productLabel':
      return 'productLabel';
    case 'registrationCertificate':
    case 'insurance':
      return 'vehicleDocument';
    case 'serviceReceipt':
      return 'serviceBill';
    case 'manual':
      return 'manual';
    default:
      return 'unknown';
  }
}

// ── Document Classification ──────────────────────────────────────────────────

export function classifyDocumentText(
  text: string,
  hintDocType?: DocumentType
): {
  documentClass: OcrDocumentClass;
  confidence: ExtractionConfidence;
  reason: string;
} {
  const lower = text.toLowerCase();

  const scores: Record<Exclude<OcrDocumentClass, 'unknown'>, number> = {
    receiptInvoice: 0,
    warrantyCard: 0,
    productLabel: 0,
    vehicleDocument: 0,
    serviceBill: 0,
    manual: 0,
  };

  // Vehicle document rules
  const vehicleKeywords = [
    'registration certificate',
    'certificate of registration',
    'rc book',
    'chassis no',
    'engine no',
    'regn no',
    'reg. no',
    'registering authority',
    'rto',
    'fuel type',
    'cubic capacity',
    'seating capacity',
    'motor insurance',
    'vehicle',
    'two wheeler',
    'lmv',
    'parivahan',
    'idv',
  ];
  for (const kw of vehicleKeywords) {
    if (lower.includes(kw)) scores.vehicleDocument += 2;
  }
  if (/\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{4}\b/.test(text)) {
    scores.vehicleDocument += 3;
  }

  // Service bill rules
  const serviceKeywords = [
    'service invoice',
    'service bill',
    'service receipt',
    'job card',
    'labour charges',
    'labor charges',
    'spare parts',
    'technician',
    'servicing',
    'work performed',
    'odometer',
    'maintenance',
  ];
  for (const kw of serviceKeywords) {
    if (lower.includes(kw)) scores.serviceBill += 2;
  }

  // Receipt / Invoice rules
  const invoiceKeywords = [
    'tax invoice',
    'retail invoice',
    'bill of supply',
    'gstin',
    'cgst',
    'sgst',
    'igst',
    'grand total',
    'net payable',
    'invoice no',
    'bill no',
    'sold by',
    'hsn',
    'subtotal',
    'qty',
  ];
  for (const kw of invoiceKeywords) {
    if (lower.includes(kw)) scores.receiptInvoice += 2;
  }
  if (/(₹|rs\.?|inr)\s*[\d,]+/i.test(text)) {
    scores.receiptInvoice += 1;
  }

  // Warranty card rules
  const warrantyKeywords = [
    'warranty card',
    'warranty certificate',
    'limited warranty',
    'manufacturer warranty',
    'terms of warranty',
    'warranty period',
    'dealer stamp',
    'valid from date of purchase',
    'warranty registration',
  ];
  for (const kw of warrantyKeywords) {
    if (lower.includes(kw)) scores.warrantyCard += 3;
  }
  if (lower.includes('warranty') && !lower.includes('tax invoice')) {
    scores.warrantyCard += 1;
  }

  // Product label rules
  const labelKeywords = [
    'model no',
    'serial no',
    's/n',
    'imei',
    'made in',
    'mfg date',
    '230v',
    '50hz',
    'star rating',
    'watts',
    'mrp',
    'net qty',
  ];
  for (const kw of labelKeywords) {
    if (lower.includes(kw)) scores.productLabel += 2;
  }

  // Manual rules
  const manualKeywords = [
    'user manual',
    "owner's manual",
    'instruction manual',
    'operating instructions',
    'safety instructions',
    'table of contents',
    'troubleshooting',
    'installation guide',
  ];
  for (const kw of manualKeywords) {
    if (lower.includes(kw)) scores.manual += 3;
  }

  // Pick highest score
  let bestClass: OcrDocumentClass = 'unknown';
  let bestScore = 0;
  let secondScore = 0;

  for (const [cls, sc] of Object.entries(scores) as [
    Exclude<OcrDocumentClass, 'unknown'>,
    number,
  ][]) {
    if (sc > bestScore) {
      secondScore = bestScore;
      bestScore = sc;
      bestClass = cls;
    } else if (sc > secondScore) {
      secondScore = sc;
    }
  }

  if (bestScore === 0) {
    if (hintDocType) {
      const hintClass = mapDocumentTypeToOcrClass(hintDocType);
      return {
        documentClass: hintClass,
        confidence: 'low',
        reason: 'No strong type keywords found; using your selected scan option.',
      };
    }
    return {
      documentClass: 'unknown',
      confidence: 'low',
      reason: 'Could not determine document type from text.',
    };
  }

  const margin = bestScore - secondScore;
  const confidence: ExtractionConfidence =
    bestScore >= 5 && margin >= 2 ? 'high' : bestScore >= 3 ? 'medium' : 'low';

  return {
    documentClass: bestClass,
    confidence,
    reason: `Matched ${bestClass} indicators (score ${bestScore}).`,
  };
}

// ── Date Parsing (Indian & ISO formats) ──────────────────────────────────────

function toIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (year < 100) {
    year += year >= 70 ? 1900 : 2000;
  }
  if (year < 1980 || year > 2099) return null;

  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

interface DateMatch {
  iso: string;
  raw: string;
  context: string;
  index: number;
}

export function extractAllDates(text: string): DateMatch[] {
  const matches: DateMatch[] = [];
  const seen = new Set<string>();

  const pushMatch = (iso: string | null, raw: string, index: number) => {
    if (!iso) return;
    const start = Math.max(0, index - 40);
    const context = text.slice(start, index).toLowerCase();
    const key = `${iso}@${index}`;
    if (!seen.has(key)) {
      seen.add(key);
      matches.push({ iso, raw, context, index });
    }
  };

  // 1. DD-Jan-2026 / 10 Jan 2026 / 10 January 2026
  const namedMonthRegex =
    /\b(\d{1,2})[\s\-\/,]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s\-\/,]+(\d{2,4})\b/gi;
  for (const m of text.matchAll(namedMonthRegex)) {
    const day = parseInt(m[1], 10);
    const month = MONTH_MAP[m[2].toLowerCase()];
    const year = parseInt(m[3], 10);
    pushMatch(toIsoDate(year, month, day), m[0], m.index ?? 0);
  }

  // 2. YYYY-MM-DD (ISO)
  const isoRegex = /\b(20\d{2}|19\d{2})[\-\/](\d{1,2})[\-\/](\d{1,2})\b/g;
  for (const m of text.matchAll(isoRegex)) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    pushMatch(toIsoDate(year, month, day), m[0], m.index ?? 0);
  }

  // 3. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (Indian standard)
  const dmyRegex = /\b(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})\b/g;
  for (const m of text.matchAll(dmyRegex)) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    pushMatch(toIsoDate(year, month, day), m[0], m.index ?? 0);
  }

  return matches;
}

function extractPurchaseDate(text: string): ExtractedField<string> {
  const all = extractAllDates(text);
  if (all.length === 0) {
    return {
      value: undefined,
      confidence: 'low',
      needsCheck: true,
      reason: 'Purchase date not found — please confirm.',
    };
  }

  const purchaseLabels =
    /(invoice\s*date|bill\s*date|purchase\s*date|date\s*of\s*purchase|regn\.?\s*date|registration\s*date|date\s*of\s*reg|dated|date\s*[:\-])/i;
  const excludeLabels =
    /(valid\s*(?:up\s*to|till)|expiry|exp\.?\s*date|due\s*date|mfg\.?\s*date|dob|birth)/i;

  const labeledPurchase = all.filter(
    (d) => purchaseLabels.test(d.context) && !excludeLabels.test(d.context)
  );

  if (labeledPurchase.length === 1) {
    return {
      value: labeledPurchase[0].iso,
      confidence: 'high',
      needsCheck: false,
    };
  }

  const uniqueDates = Array.from(new Set(all.filter((d) => !excludeLabels.test(d.context)).map((d) => d.iso)));

  if (labeledPurchase.length > 1) {
    return {
      value: labeledPurchase[0].iso,
      confidence: 'low',
      needsCheck: true,
      reason: 'Multiple labeled dates found — please check.',
    };
  }

  if (uniqueDates.length === 1) {
    return {
      value: uniqueDates[0],
      confidence: 'medium',
      needsCheck: true,
      reason: 'Date label unclear — please confirm purchase date.',
    };
  }

  return {
    value: uniqueDates[0],
    confidence: 'low',
    needsCheck: true,
    reason: 'Multiple dates found in document — please check.',
  };
}

// ── Price Extraction (₹ and Rs formats) ──────────────────────────────────────

function parseIndianNumber(raw: string): number | undefined {
  const cleaned = raw.replace(/,/g, '').trim();
  const num = parseFloat(cleaned);
  if (isNaN(num) || num <= 0) return undefined;
  return num;
}

function extractPurchasePrice(text: string): ExtractedField<number> {
  // 1. Labeled totals (highest priority)
  const labeledRegex =
    /(?:grand\s*total|net\s*payable|total\s*amount|invoice\s*value|amount\s*paid|net\s*amount|total\s*bill|total)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)(?:\/\-)?/gi;
  const labeledMatches: number[] = [];
  for (const m of text.matchAll(labeledRegex)) {
    const val = parseIndianNumber(m[1]);
    if (val !== undefined && val >= 50) {
      labeledMatches.push(val);
    }
  }

  if (labeledMatches.length > 0) {
    // Prefer the largest grand/net total (or last total on receipt)
    const uniqueTotals = Array.from(new Set(labeledMatches));
    const chosen = labeledMatches[labeledMatches.length - 1];
    if (uniqueTotals.length === 1) {
      return { value: chosen, confidence: 'high', needsCheck: false };
    }
    return {
      value: Math.max(...uniqueTotals),
      confidence: 'medium',
      needsCheck: true,
      reason: 'Multiple total amounts found — please check.',
    };
  }

  // 2. Explicit ₹ / Rs. / INR amounts
  const currencyRegex = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:\/\-)?/gi;
  const currencyMatches: number[] = [];
  for (const m of text.matchAll(currencyRegex)) {
    const val = parseIndianNumber(m[1]);
    if (val !== undefined && val >= 50) {
      currencyMatches.push(val);
    }
  }

  if (currencyMatches.length === 1) {
    return {
      value: currencyMatches[0],
      confidence: 'medium',
      needsCheck: false,
    };
  }

  if (currencyMatches.length > 1) {
    return {
      value: Math.max(...currencyMatches),
      confidence: 'low',
      needsCheck: true,
      reason: 'Multiple prices found without a clear total — please check.',
    };
  }

  return {
    value: undefined,
    confidence: 'low',
    needsCheck: true,
    reason: 'Purchase price not found — please check.',
  };
}

// ── Warranty Duration Extraction ─────────────────────────────────────────────

function extractWarrantyDuration(text: string): ExtractedField<number> {
  const durations: number[] = [];

  // Match "12 months", "24 mos", "2 years", "1 yr"
  const monthRegex = /(\d{1,3})\s*(?:months?|mos?|mths?)\b/gi;
  for (const m of text.matchAll(monthRegex)) {
    const val = parseInt(m[1], 10);
    if (val > 0 && val <= 240) {
      durations.push(val);
    }
  }

  const yearRegex = /(\d{1,2})\s*(?:years?|yrs?)\b/gi;
  for (const m of text.matchAll(yearRegex)) {
    const val = parseInt(m[1], 10);
    if (val > 0 && val <= 20) {
      durations.push(val * 12);
    }
  }

  const unique = Array.from(new Set(durations));

  if (unique.length === 1) {
    // Verify warranty context exists
    if (/warrant|guarant|cover/i.test(text)) {
      return { value: unique[0], confidence: 'high', needsCheck: false };
    }
    return {
      value: unique[0],
      confidence: 'low',
      needsCheck: true,
      reason: 'Duration found without clear warranty label — please check.',
    };
  }

  if (unique.length > 1) {
    // e.g. "1 year comprehensive, 10 years on compressor"
    return {
      value: undefined,
      confidence: 'low',
      needsCheck: true,
      reason: `Multiple warranty durations found (${unique.join(' / ')} months) — please confirm.`,
    };
  }

  if (/warranty/i.test(text)) {
    return {
      value: undefined,
      confidence: 'low',
      needsCheck: true,
      reason: 'Warranty mentioned but duration is unclear — please enter months.',
    };
  }

  return {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
}

// ── Brand, Category & Product Name ───────────────────────────────────────────

function extractBrand(text: string): ExtractedField<string> {
  for (const brand of KNOWN_BRANDS) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(text)) {
      return { value: brand, confidence: 'high', needsCheck: false };
    }
  }
  return { value: undefined, confidence: 'low', needsCheck: true, reason: 'Brand not recognized.' };
}

function guessCategory(
  text: string,
  docClass: OcrDocumentClass
): ExtractedField<AssetCategory> {
  if (docClass === 'vehicleDocument') {
    return { value: 'vehicle', confidence: 'high', needsCheck: false };
  }

  const lower = text.toLowerCase();
  if (
    /\b(ac|air conditioner|split ac|washing machine|refrigerator|fridge|microwave|tv|television|oled|qled|geyser|water purifier|ro purifier|dishwasher|chimney|mixer|grinder)\b/.test(
      lower
    )
  ) {
    return { value: 'homeAppliance', confidence: 'high', needsCheck: false };
  }

  if (
    /\b(laptop|macbook|iphone|smartphone|mobile|phone|tablet|ipad|camera|printer|monitor|router|earbuds|airpods|headphones|smartwatch|imei|ssd|hard drive)\b/.test(
      lower
    )
  ) {
    return { value: 'electronics', confidence: 'high', needsCheck: false };
  }

  if (/\b(car|bike|scooter|motorcycle|suv|sedan|hatchback|chassis|engine no|rto)\b/.test(lower)) {
    return { value: 'vehicle', confidence: 'high', needsCheck: false };
  }

  if (/\b(drill|saw|grinder|wrench|tool kit|pressure washer)\b/.test(lower)) {
    return { value: 'tools', confidence: 'medium', needsCheck: false };
  }

  if (/\b(sofa|chair|table|bed|mattress|wardrobe|desk|bookshelf)\b/.test(lower)) {
    return { value: 'furniture', confidence: 'medium', needsCheck: false };
  }

  return {
    value: 'homeAppliance',
    confidence: 'low',
    needsCheck: true,
    reason: 'Category guessed — please confirm.',
  };
}

function extractProductName(
  text: string,
  brand?: string,
  docClass?: OcrDocumentClass
): ExtractedField<string> {
  const labeledRegex =
    /(?:product\s*name|item\s*description|description|item\s*name|product|maker'?s\s*class|model\s*description|vehicle\s*model)\s*[:\-]\s*([^\n]{3,70})/i;
  const m = text.match(labeledRegex);
  if (m && m[1]) {
    const cleaned = m[1].trim().replace(/\s{2,}/g, ' ');
    if (cleaned.length >= 3 && !/^(qty|rate|amount|price|tax)$/i.test(cleaned)) {
      return { value: cleaned, confidence: 'high', needsCheck: false };
    }
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  // Look for a line containing the brand + product words
  if (brand) {
    const brandLine = lines.find(
      (l) =>
        new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(l) &&
        !/^(sold by|dealer|authorized|service center|brand)/i.test(l) &&
        l.length <= 75
    );
    if (brandLine) {
      return {
        value: brandLine,
        confidence: 'medium',
        needsCheck: true,
        reason: 'Extracted from document line — please check.',
      };
    }
  }

  if (docClass === 'vehicleDocument') {
    const makerLine = lines.find((l) => /(?:maker|model|class)\s*[:\-]/i.test(l));
    if (makerLine) {
      return {
        value: makerLine.replace(/^[^:]+:\s*/, '').trim(),
        confidence: 'medium',
        needsCheck: true,
        reason: 'Please verify vehicle name.',
      };
    }
  }

  return {
    value: undefined,
    confidence: 'low',
    needsCheck: true,
    reason: 'Product name not clearly identified — please enter.',
  };
}

// ── Identifiers & Contact ────────────────────────────────────────────────────

function extractFieldByPattern(
  text: string,
  regex: RegExp,
  missingReason?: string
): ExtractedField<string> {
  const m = text.match(regex);
  if (m && m[1]) {
    return {
      value: m[1].trim(),
      confidence: 'high',
      needsCheck: false,
    };
  }
  return {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
    reason: missingReason,
  };
}

function extractSeller(text: string): ExtractedField<string> {
  for (const seller of KNOWN_SELLERS) {
    const regex = new RegExp(`\\b${seller.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(text)) {
      return { value: seller, confidence: 'high', needsCheck: false };
    }
  }

  const labeled = text.match(/(?:sold\s*by|dealer|seller|store)\s*[:\-]\s*([^\n]{3,60})/i);
  if (labeled && labeled[1]) {
    return {
      value: labeled[1].trim(),
      confidence: 'medium',
      needsCheck: false,
    };
  }

  return { value: undefined, confidence: 'low', needsCheck: false };
}

function extractCustomerCare(text: string): ExtractedField<string> {
  // Look near customer care / helpline / toll free keywords first
  const sectionMatch = text.match(
    /(?:customer\s*care|helpline|toll\s*free|support|service\s*centre|call\s*us)[^\n]{0,60}?((?:\+?91[\s\-]?)?(?:1800[\s\-]?\d{3,4}[\s\-]?\d{4}|1860[\s\-]?\d{3}[\s\-]?\d{4}|[6-9]\d{9}|0\d{2,4}[\s\-]?\d{6,8}))/i
  );
  if (sectionMatch && sectionMatch[1]) {
    return {
      value: sectionMatch[1].trim(),
      confidence: 'high',
      needsCheck: false,
    };
  }

  // Fallback to standalone 1800/1860 toll-free number
  const tollFree = text.match(/\b(1800[\s\-]?\d{3,4}[\s\-]?\d{4}|1860[\s\-]?\d{3}[\s\-]?\d{4})\b/);
  if (tollFree && tollFree[1]) {
    return {
      value: tollFree[1].trim(),
      confidence: 'medium',
      needsCheck: false,
    };
  }

  return { value: undefined, confidence: 'low', needsCheck: false };
}

// ── Vehicle-Specific Extraction ──────────────────────────────────────────────

function extractVehicleFields(text: string): VehicleExtractedFields {
  const regMatch = text.match(
    /(?:reg(?:n|istration)?\.?\s*(?:no|number)\.?\s*[:\-]?\s*)?\b([A-Z]{2}[\s\-]?\d{1,2}[\s\-]?[A-Z]{1,3}[\s\-]?\d{4})\b/
  );
  const registrationNumber: ExtractedField<string> = regMatch
    ? { value: regMatch[1].replace(/\s+/g, ' ').trim(), confidence: 'high', needsCheck: false }
    : { value: undefined, confidence: 'low', needsCheck: true, reason: 'Registration number not found.' };

  const chassisNumber = extractFieldByPattern(
    text,
    /(?:chassis\s*(?:no|number)?|vin)\s*[:\-]?\s*([A-HJ-NPR-Z0-9]{8,22})/i
  );

  const engineNumber = extractFieldByPattern(
    text,
    /(?:engine|motor)\s*(?:no\.?|number)\s*[:\-]?\s*([A-Z0-9]{6,20})/i
  );

  const fuelMatch = text.match(
    /(?:fuel(?:\s*type)?\s*[:\-]?\s*)?\b(Petrol|Diesel|Electric|CNG|LPG|Hybrid)\b/i
  );
  const fuelType: ExtractedField<string> = fuelMatch
    ? { value: fuelMatch[1].trim(), confidence: 'high', needsCheck: false }
    : { value: undefined, confidence: 'low', needsCheck: false };

  const ownerName = extractFieldByPattern(
    text,
    /(?:owner(?:'s)?\s*name|regd\.?\s*owner|name\s*of\s*owner|insured\s*name)\s*[:\-]\s*([A-Za-z \.]{3,45})/i
  );

  // Valid Upto / Insurance Expiry
  let validUpto: ExtractedField<string> = {
    value: undefined,
    confidence: 'low',
    needsCheck: true,
    reason: 'Validity / expiry date not found — please check.',
  };
  const validMatch = text.match(
    /(?:valid\s*(?:up\s*to|till)|fitness\s*valid\s*(?:up\s*to|till)|regn\.?\s*validity|expiry\s*date|insurance\s*valid\s*upto)\s*[:\-]?\s*([^\n]{6,25})/i
  );
  if (validMatch && validMatch[1]) {
    const parsed = extractAllDates(validMatch[1]);
    if (parsed.length > 0) {
      validUpto = { value: parsed[0].iso, confidence: 'high', needsCheck: false };
    }
  }

  // Insurer or RTO Office
  let rtoOrInsurer: ExtractedField<string> = {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
  let insuranceProvider: ExtractedField<string> = {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
  const matchedInsurer = KNOWN_INSURERS.find((ins) =>
    new RegExp(`\\b${ins.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)
  );
  if (matchedInsurer) {
    rtoOrInsurer = { value: matchedInsurer, confidence: 'high', needsCheck: false };
    insuranceProvider = { value: matchedInsurer, confidence: 'high', needsCheck: false };
  } else {
    const rtoMatch = text.match(
      /(?:registering\s*authority|rto(?:\s*office)?|issuing\s*office)\s*[:\-]\s*([^\n]{3,45})/i
    );
    if (rtoMatch && rtoMatch[1]) {
      rtoOrInsurer = { value: rtoMatch[1].trim(), confidence: 'medium', needsCheck: false };
    }
  }

  const insurancePolicyNumber = extractFieldByPattern(
    text,
    /(?:policy\s*(?:no|number|#)\.?|certificate\s*no\.?)\s*[:\-]?\s*([A-Z0-9\-\/]{5,30})/i
  );

  // Insurance Expiry (look for Period of Insurance ... to <date> or Insurance Valid Upto)
  let insuranceExpiry: ExtractedField<string> = {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
  const insExpMatch = text.match(
    /(?:period\s*of\s*insurance[^\n]{0,40}\bto\b|insurance\s*(?:valid\s*(?:up\s*to|till)|expiry)|policy\s*(?:end|expiry)\s*date)\s*[:\-]?\s*([^\n]{6,25})/i
  );
  if (insExpMatch && insExpMatch[1]) {
    const parsed = extractAllDates(insExpMatch[1]);
    if (parsed.length > 0) {
      insuranceExpiry = { value: parsed[0].iso, confidence: 'high', needsCheck: false };
    }
  } else if (/policy\s*no|motor\s*insurance|idv/i.test(text) && validUpto.value) {
    insuranceExpiry = { ...validUpto };
  }

  // PUC Expiry
  let pucExpiry: ExtractedField<string> = {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
  const pucMatch = text.match(
    /(?:puc\s*valid\s*(?:up\s*to|till)|emission\s*valid\s*(?:up\s*to|till))\s*[:\-]?\s*([^\n]{6,25})/i
  );
  if (pucMatch && pucMatch[1]) {
    const parsed = extractAllDates(pucMatch[1]);
    if (parsed.length > 0) {
      pucExpiry = { value: parsed[0].iso, confidence: 'high', needsCheck: false };
    }
  }

  // Registration / Fitness Expiry
  let registrationExpiry: ExtractedField<string> = {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
  if (/registration\s*certificate|certificate\s*of\s*registration|rc\s*book|registering\s*authority/i.test(text) && validUpto.value) {
    registrationExpiry = { ...validUpto };
  }

  // Odometer Reading
  let odometerReading: ExtractedField<number> = {
    value: undefined,
    confidence: 'low',
    needsCheck: false,
  };
  const odoMatch = text.match(/(?:odometer|mileage|km\s*reading)\s*[:\-]?\s*([\d,]+)\s*(?:km|kms)?/i);
  if (odoMatch && odoMatch[1]) {
    const km = parseInt(odoMatch[1].replace(/,/g, ''), 10);
    if (!isNaN(km) && km > 0) {
      odometerReading = { value: km, confidence: 'medium', needsCheck: false };
    }
  }

  return {
    registrationNumber,
    chassisNumber,
    engineNumber,
    fuelType,
    ownerName,
    validUpto,
    rtoOrInsurer,
    insuranceProvider,
    insurancePolicyNumber,
    insuranceExpiry,
    pucExpiry,
    registrationExpiry,
    odometerReading,
  };
}

// ── Main Entry Point ─────────────────────────────────────────────────────────

export function extractDocumentFields(
  rawText: string,
  hintDocType?: DocumentType,
  overrideClass?: OcrDocumentClass
): OcrExtractionResult {
  const fullText = maskSensitivePaymentDetails(rawText);
  const classification = overrideClass
    ? {
        documentClass: overrideClass,
        confidence: 'high' as ExtractionConfidence,
        reason: 'Selected by user.',
      }
    : classifyDocumentText(fullText, hintDocType);

  const documentClass = classification.documentClass;
  const documentType = mapOcrClassToDocumentType(documentClass, fullText);

  const brand = extractBrand(fullText);
  const categoryGuess = guessCategory(fullText, documentClass);
  const productName = extractProductName(fullText, brand.value, documentClass);

  const modelNumber = extractFieldByPattern(
    fullText,
    /(?:model\s*(?:no|number|name|#)?|m\/n|part\s*no\.?)\s*[:\-]\s*([A-Z0-9\-\/\.]{3,28})/i
  );
  const serialNumber = extractFieldByPattern(
    fullText,
    /(?:serial\s*(?:no|number|#)?|s\/n|sr\.?\s*no\.?|sl\.?\s*no\.?)\s*[:\-]\s*([A-Z0-9\-\/]{5,28})/i
  );
  const imeiNumber = extractFieldByPattern(
    fullText,
    /IMEI(?:\s*(?:No|Number|#)\.?)?\s*[:\-]?\s*(\d{15})\b/i
  );

  const purchaseDate = extractPurchaseDate(fullText);
  const purchasePrice = extractPurchasePrice(fullText);
  const seller = extractSeller(fullText);
  const invoiceNumber = extractFieldByPattern(
    fullText,
    /(?:tax\s*)?(?:invoice|bill|receipt|inv|policy)\s*(?:no|number|#)\.?\s*[:\-]\s*([A-Z0-9\-\/]{3,30})/i
  );
  const gstinMatch = fullText.match(
    /\b(\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1})\b/
  );
  const gstin: ExtractedField<string> = gstinMatch
    ? { value: gstinMatch[1], confidence: 'high', needsCheck: false }
    : { value: undefined, confidence: 'low', needsCheck: false };

  const warrantyDurationMonths = extractWarrantyDuration(fullText);
  const customerCareNumber = extractCustomerCare(fullText);
  const vehicle = extractVehicleFields(fullText);

  return {
    documentClass,
    documentType,
    classificationConfidence: classification.confidence,
    classificationReason: classification.reason,
    fullText,
    productName,
    brand,
    categoryGuess,
    modelNumber,
    serialNumber,
    imeiNumber,
    purchaseDate,
    purchasePrice,
    seller,
    invoiceNumber,
    gstin,
    warrantyDurationMonths,
    customerCareNumber,
    vehicle,
  };
}
