import {
  buildClaimChecklist,
  buildClaimPacketHtml,
} from '../../src/logic/warrantyClaim';
import { warrantyClaimRepository } from '../../src/db/claims';
import type { Asset, WarrantyClaim } from '../../src/types/models';

const REF_DATE = new Date('2026-06-01T00:00:00Z');

describe('Warranty Claim Mode', () => {
  const completeAsset: Asset = {
    id: 'ast-claim-1',
    name: 'LG Split AC',
    category: 'homeAppliance',
    brand: 'LG',
    modelNumber: 'TS-Q19YNZE',
    serialNumber: 'SN998123',
    purchaseDate: '2026-01-10',
    seller: 'Croma',
    invoiceNumber: 'INV-1001',
    warrantyProvider: 'LG India',
    warrantyStartDate: '2026-01-10',
    warrantyEndDate: '2028-01-09',
    customerCareNumber: '1800-315-9999',
    photos: [],
    documents: [
      { id: 'd1', type: 'invoice', fileUri: 'file:///inv.jpg', addedAt: '2026-01-10T10:00:00Z' },
      { id: 'd2', type: 'warrantyCard', fileUri: 'file:///wc.jpg', addedAt: '2026-01-10T10:00:00Z' },
    ],
    maintenanceTasks: [],
    serviceHistory: [
      {
        id: 's1',
        date: '2026-04-15',
        serviceProvider: 'LG Care',
        cost: 800,
        workPerformed: 'Jet wash cleaning',
      },
    ],
    reminders: [],
    createdAt: '2026-01-10T10:00:00Z',
    updatedAt: '2026-01-10T10:00:00Z',
  };

  it('builds a clean checklist with zero missing flags when all items are present', () => {
    const checklist = buildClaimChecklist(completeAsset, REF_DATE);
    expect(checklist.missingFlags).toEqual([]);
    expect(checklist.isExpired).toBe(false);
    expect(checklist.warrantyStatus).toBe('active');
    expect(checklist.serviceHistory).toHaveLength(1);
  });

  it('flags missing invoice, warranty card, serial number, purchase date, and customer care', () => {
    const bareAsset: Asset = {
      id: 'ast-bare',
      name: 'Mixer Grinder',
      category: 'homeAppliance',
      warrantyEndDate: '2026-01-01', // Expired relative to 2026-06-01
      photos: [],
      documents: [],
      maintenanceTasks: [],
      serviceHistory: [],
      reminders: [],
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    };

    const checklist = buildClaimChecklist(bareAsset, REF_DATE);
    expect(checklist.isExpired).toBe(true);
    expect(checklist.missingFlags).toContain('invoiceMissing');
    expect(checklist.missingFlags).toContain('warrantyCardMissing');
    expect(checklist.missingFlags).toContain('serialNumberMissing');
    expect(checklist.missingFlags).toContain('purchaseDateMissing');
    expect(checklist.missingFlags).toContain('customerCareMissing');
  });

  it('generates HTML claim packet with summary, issue description, and escaped content', () => {
    const checklist = buildClaimChecklist(completeAsset, REF_DATE);
    const html = buildClaimPacketHtml({
      asset: completeAsset,
      checklist,
      issueDescription: 'Cooling stopped & E5 error <urgent>',
      notes: 'Ticket #LG-551',
      problemPhotos: [{ title: 'Problem Photo 1', dataUri: 'data:image/jpeg;base64,AAA' }],
      attachedDocImages: [{ title: 'Invoice', dataUri: 'data:image/jpeg;base64,BBB' }],
      generatedAt: '2026-06-01T10:00:00Z',
    });

    expect(html).toContain('LG Split AC');
    expect(html).toContain('TS-Q19YNZE');
    expect(html).toContain('Cooling stopped &amp; E5 error &lt;urgent&gt;');
    expect(html).toContain('Ticket #LG-551');
    expect(html).toContain('Jet wash cleaning');
    expect(html).toContain('Problem Photo 1');
  });

  it('inserts, updates status/notes, retrieves, and deletes claims in warrantyClaimRepository', async () => {
    const claim: WarrantyClaim = {
      id: 'clm-test-1',
      assetId: 'ast-claim-1',
      status: 'draft',
      issueDescription: 'Compressor noise',
      mediaUris: ['file:///photo1.jpg'],
      packetUri: 'file:///packet.pdf',
      notes: 'Initial draft',
      createdAt: '2026-06-01T10:00:00Z',
      updatedAt: '2026-06-01T10:00:00Z',
    };

    await warrantyClaimRepository.insert(claim);
    const list = await warrantyClaimRepository.getForAsset('ast-claim-1');
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('draft');

    await warrantyClaimRepository.update({
      ...claim,
      status: 'submitted',
      notes: 'Submitted via WhatsApp #LG-900',
    });
    const updated = await warrantyClaimRepository.getById('clm-test-1');
    expect(updated?.status).toBe('submitted');
    expect(updated?.notes).toBe('Submitted via WhatsApp #LG-900');

    await warrantyClaimRepository.delete('clm-test-1');
    expect(await warrantyClaimRepository.getById('clm-test-1')).toBeNull();
  });
});
