import {
  classifyDocumentText,
  extractAllDates,
  extractDocumentFields,
} from '../../src/logic/ocrExtraction';

describe('OCR Document Classification & Field Extraction', () => {
  it('extracts fields from a standard Indian appliance tax invoice', () => {
    const sampleInvoice = `
      CROMA - INFINITI RETAIL LTD
      GSTIN: 27AAACI1234F1Z5
      TAX INVOICE
      Invoice No: INV-2026-88412
      Invoice Date: 10/01/2026
      Sold By: Croma Electronics
      Product Name: LG 1.5 Ton 5 Star Dual Inverter Split AC
      Model No: TS-Q19YNZE
      Serial No: SN99812345LG
      Qty: 1   HSN: 8415
      CGST 14% + SGST 14%
      Grand Total: ₹ 42,990.00
      Warranty: 12 months comprehensive warranty
      Customer Care: 1800-315-9999
    `;

    const result = extractDocumentFields(sampleInvoice);

    expect(result.documentClass).toBe('receiptInvoice');
    expect(result.documentType).toBe('invoice');
    expect(result.classificationConfidence).toBe('high');

    expect(result.brand.value).toBe('LG');
    expect(result.categoryGuess.value).toBe('homeAppliance');
    expect(result.productName.value).toContain('LG 1.5 Ton 5 Star Dual Inverter Split AC');
    expect(result.modelNumber.value).toBe('TS-Q19YNZE');
    expect(result.serialNumber.value).toBe('SN99812345LG');
    expect(result.purchaseDate.value).toBe('2026-01-10');
    expect(result.purchaseDate.needsCheck).toBe(false);
    expect(result.purchasePrice.value).toBe(42990);
    expect(result.purchasePrice.needsCheck).toBe(false);
    expect(result.seller.value).toBe('Croma');
    expect(result.invoiceNumber.value).toBe('INV-2026-88412');
    expect(result.gstin.value).toBe('27AAACI1234F1Z5');
    expect(result.warrantyDurationMonths.value).toBe(12);
    expect(result.customerCareNumber.value).toBe('1800-315-9999');
  });

  it('extracts IMEI, Rs price, and named-month Indian date from a smartphone invoice', () => {
    const phoneInvoice = `
      RELIANCE DIGITAL
      RETAIL INVOICE
      Bill No: RD/CHN/4401
      Bill Date: 10-Jan-2026
      Item Description: Samsung Galaxy S25 Ultra 256GB
      Model: SM-S938B
      IMEI No: 356938104829104
      Net Payable: Rs. 1,24,999/-
      1 year manufacturer warranty
      Helpline: 1800-407-267864
    `;

    const result = extractDocumentFields(phoneInvoice);

    expect(result.documentClass).toBe('receiptInvoice');
    expect(result.brand.value).toBe('Samsung');
    expect(result.categoryGuess.value).toBe('electronics');
    expect(result.imeiNumber.value).toBe('356938104829104');
    expect(result.purchaseDate.value).toBe('2026-01-10');
    expect(result.purchasePrice.value).toBe(124999);
    expect(result.seller.value).toBe('Reliance Digital');
    expect(result.warrantyDurationMonths.value).toBe(12);
  });

  it('flags ambiguous warranty durations and missing purchase date as needsCheck', () => {
    const warrantyCard = `
      WHIRLPOOL WARRANTY CARD
      LIMITED WARRANTY CERTIFICATE
      Model No: IFW-7512
      Serial No: WP202600112
      Terms of Warranty:
      1 year comprehensive warranty on product and 10 years warranty on motor.
      Valid from date of purchase. Dealer Stamp required.
    `;

    const result = extractDocumentFields(warrantyCard);

    expect(result.documentClass).toBe('warrantyCard');
    expect(result.documentType).toBe('warrantyCard');
    expect(result.brand.value).toBe('Whirlpool');
    // Missing purchase date -> must NOT guess!
    expect(result.purchaseDate.value).toBeUndefined();
    expect(result.purchaseDate.needsCheck).toBe(true);
    // Multiple durations (12 vs 120 months) -> must NOT guess silently!
    expect(result.warrantyDurationMonths.value).toBeUndefined();
    expect(result.warrantyDurationMonths.needsCheck).toBe(true);
  });

  it('classifies a vehicle RC document and extracts vehicle-specific fields', () => {
    const rcText = `
      GOVERNMENT OF TAMIL NADU
      CERTIFICATE OF REGISTRATION
      Registering Authority: RTO Chennai South
      Regn. No: TN 09 AB 4321
      Date of Reg: 15/03/2024
      Valid Upto: 14/03/2039
      Owner Name: Karthik Subramanian
      Maker's Class: Honda City ZX CVT
      Chassis No: MAKGM6540RN102938
      Engine No: L15Z19082736
      Fuel Type: Petrol
    `;

    const result = extractDocumentFields(rcText);

    expect(result.documentClass).toBe('vehicleDocument');
    expect(result.documentType).toBe('registrationCertificate');
    expect(result.categoryGuess.value).toBe('vehicle');
    expect(result.brand.value).toBe('Honda');
    expect(result.vehicle.registrationNumber.value).toBe('TN 09 AB 4321');
    expect(result.vehicle.chassisNumber.value).toBe('MAKGM6540RN102938');
    expect(result.vehicle.engineNumber.value).toBe('L15Z19082736');
    expect(result.vehicle.fuelType.value).toBe('Petrol');
    expect(result.vehicle.ownerName.value).toBe('Karthik Subramanian');
    expect(result.vehicle.validUpto.value).toBe('2039-03-14');
    expect(result.purchaseDate.value).toBe('2024-03-15');
  });

  it('classifies a product label accurately', () => {
    const labelText = `
      BOSCH HOME APPLIANCES
      Model No: WGA2540SIN
      S/N: BSH88271625
      230V ~ 50Hz   2100 Watts
      Made in India
      Mfg Date: 12/2025
    `;

    const cls = classifyDocumentText(labelText);
    expect(cls.documentClass).toBe('productLabel');

    const result = extractDocumentFields(labelText);
    expect(result.brand.value).toBe('Bosch');
    expect(result.modelNumber.value).toBe('WGA2540SIN');
    expect(result.serialNumber.value).toBe('BSH88271625');
  });

  it('classifies a service bill accurately', () => {
    const serviceText = `
      DAIKIN AUTHORIZED SERVICE CENTRE
      SERVICE BILL / JOB CARD
      Receipt No: SRV-9021
      Date: 18-Feb-2026
      Work Performed: AC Jet Pump Servicing & Gas Top-up
      Labour Charges: Rs. 800
      Spare Parts: Rs. 1650
      Grand Total: ₹ 2,450.00
    `;

    const result = extractDocumentFields(serviceText);
    expect(result.documentClass).toBe('serviceBill');
    expect(result.documentType).toBe('serviceReceipt');
    expect(result.purchasePrice.value).toBe(2450);
    expect(result.purchaseDate.value).toBe('2026-02-18');
  });

  it('handles noisy / unreadable text safely without crashing or guessing dates', () => {
    const noisyText = 'blurry text xYz 123 ###';
    const result = extractDocumentFields(noisyText);

    expect(result.documentClass).toBe('unknown');
    expect(result.documentType).toBe('other');
    expect(result.productName.needsCheck).toBe(true);
    expect(result.purchaseDate.value).toBeUndefined();
    expect(result.purchaseDate.needsCheck).toBe(true);
  });

  it('parses Indian date formats and rejects invalid calendar dates', () => {
    const dates = extractAllDates('Date: 29/02/2024 and 31/02/2026 and 05-Mar-2025');
    expect(dates.map((d) => d.iso)).toEqual(['2025-03-05', '2024-02-29']);
  });
});
