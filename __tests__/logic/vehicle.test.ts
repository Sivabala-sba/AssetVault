import {
  getComplianceStatus,
  getLatestOdometerReading,
  getVehicleReminderSuggestions,
} from '../../src/logic/vehicle';
import { extractDocumentFields } from '../../src/logic/ocrExtraction';
import type { Asset } from '../../src/types/models';

const REF_DATE = new Date('2026-06-01T00:00:00Z');

describe('Vehicle Assets Logic & OCR Extraction', () => {
  describe('getComplianceStatus', () => {
    it('detects expired, expiringSoon, valid, and unknown statuses', () => {
      expect(getComplianceStatus('2026-05-01', REF_DATE).status).toBe('expired');
      expect(getComplianceStatus('2026-06-25', REF_DATE).status).toBe('expiringSoon');
      expect(getComplianceStatus('2027-01-01', REF_DATE).status).toBe('valid');
      expect(getComplianceStatus(undefined, REF_DATE).status).toBe('unknown');
    });
  });

  describe('getVehicleReminderSuggestions', () => {
    it('returns all 7 vehicle reminder suggestions and uses recorded expiry dates', () => {
      const car: Partial<Asset> = {
        id: 'v1',
        name: 'Honda City',
        category: 'vehicle',
        insuranceExpiry: '2026-11-15',
        pucExpiry: '2026-09-01',
        registrationExpiry: '2039-03-14',
        reminders: [],
      };

      const sugs = getVehicleReminderSuggestions(car, [], REF_DATE);
      expect(sugs.map((s) => s.title)).toEqual([
        'Insurance renewal',
        'PUC renewal',
        'Registration / fitness renewal',
        'Periodic service',
        'Oil change',
        'Tyre replacement',
        'Battery replacement',
      ]);

      const ins = sugs.find((s) => s.key === 'veh_insurance_renewal');
      const puc = sugs.find((s) => s.key === 'veh_puc_renewal');
      const reg = sugs.find((s) => s.key === 'veh_registration_renewal');
      expect(ins?.suggestedDueDate).toBe('2026-11-15');
      expect(puc?.suggestedDueDate).toBe('2026-09-01');
      expect(reg?.suggestedDueDate).toBe('2039-03-14');
    });

    it('filters out skipped and already-created reminders', () => {
      const car: Partial<Asset> = {
        id: 'v1',
        name: 'Honda City',
        category: 'vehicle',
        reminders: [
          {
            id: 'r1',
            assetId: 'v1',
            title: 'Honda City - Insurance renewal',
            type: 'insuranceRenewal',
            dueDate: '2026-11-15',
            alertOffsetsDays: [60, 30, 14, 3],
            status: 'upcoming',
          },
        ],
      };

      const sugs = getVehicleReminderSuggestions(car, ['veh_puc_renewal'], REF_DATE);
      expect(sugs.some((s) => s.key === 'veh_insurance_renewal')).toBe(false);
      expect(sugs.some((s) => s.key === 'veh_puc_renewal')).toBe(false);
      expect(sugs).toHaveLength(5);
    });

    it('returns empty for non-vehicle assets', () => {
      expect(
        getVehicleReminderSuggestions({ name: 'LG AC', category: 'homeAppliance' })
      ).toEqual([]);
    });
  });

  describe('getLatestOdometerReading', () => {
    it('returns the most recent odometer reading', () => {
      const car: Partial<Asset> = {
        odometerReadings: [
          { id: 'o1', date: '2026-01-10', readingKm: 12000 },
          { id: 'o2', date: '2026-05-20', readingKm: 15850 },
        ],
      };
      expect(getLatestOdometerReading(car)).toBe(15850);
    });
  });

  describe('Vehicle Insurance Paper OCR Extraction', () => {
    it('extracts insurance provider, policy number, expiry, and registration number', () => {
      const insuranceDoc = `
        ICICI LOMBARD MOTOR INSURANCE
        PRIVATE CAR PACKAGE POLICY
        Policy No: 3001/19283746/00/000
        Regn. No: KA 05 MJ 4321
        Period of Insurance: 15/11/2025 to 14/11/2026
        Chassis No: MA3EWDE1S00123456
        Engine No: K12MN9081234
        Fuel Type: Petrol
        Customer Care: 1800-2666-7777
      `;

      const res = extractDocumentFields(insuranceDoc);
      expect(res.documentClass).toBe('vehicleDocument');
      expect(res.documentType).toBe('insurance');
      expect(res.vehicle.registrationNumber.value).toBe('KA 05 MJ 4321');
      expect(res.vehicle.insuranceProvider.value).toBe('ICICI Lombard');
      expect(res.vehicle.insurancePolicyNumber.value).toBe('3001/19283746/00/000');
      expect(res.vehicle.insuranceExpiry.value).toBe('2026-11-14');
      expect(res.vehicle.chassisNumber.value).toBe('MA3EWDE1S00123456');
      expect(res.vehicle.engineNumber.value).toBe('K12MN9081234');
      expect(res.vehicle.fuelType.value).toBe('Petrol');
    });
  });
});
