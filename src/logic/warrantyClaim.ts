import { getWarrantyInfo } from './warranty';
import { formatIndianDate, formatINR } from './formatting';
import type {
  Asset,
  AssetDocument,
  ServiceHistoryEntry,
  WarrantyStatus,
} from '../types/models';

export type ClaimChecklistMissingFlag =
  | 'invoiceMissing'
  | 'warrantyCardMissing'
  | 'serialNumberMissing'
  | 'purchaseDateMissing'
  | 'customerCareMissing';

export interface ClaimChecklistData {
  productName: string;
  brand?: string;
  modelNumber?: string;
  serialNumber?: string;
  purchaseDate?: string;
  warrantyProvider?: string;
  warrantyEndDate?: string;
  warrantyStatus: WarrantyStatus;
  isExpired: boolean;
  seller?: string;
  invoiceNumber?: string;
  customerCareNumber?: string;
  claimInstructions?: string;
  serviceHistory: ServiceHistoryEntry[];
  attachedDocuments: AssetDocument[];
  missingFlags: ClaimChecklistMissingFlag[];
}

export function buildClaimChecklist(
  asset: Asset,
  referenceDate: Date = new Date()
): ClaimChecklistData {
  const warrantyInfo = getWarrantyInfo(asset, 60, referenceDate);
  const docs = asset.documents || [];
  const missingFlags: ClaimChecklistMissingFlag[] = [];

  if (!docs.some((d) => d.type === 'invoice')) {
    missingFlags.push('invoiceMissing');
  }
  if (!docs.some((d) => d.type === 'warrantyCard')) {
    missingFlags.push('warrantyCardMissing');
  }
  if (!asset.serialNumber?.trim()) {
    missingFlags.push('serialNumberMissing');
  }
  if (!asset.purchaseDate) {
    missingFlags.push('purchaseDateMissing');
  }
  if (!asset.customerCareNumber?.trim()) {
    missingFlags.push('customerCareMissing');
  }

  return {
    productName: asset.name,
    brand: asset.brand,
    modelNumber: asset.modelNumber,
    serialNumber: asset.serialNumber,
    purchaseDate: asset.purchaseDate,
    warrantyProvider: asset.warrantyProvider || asset.brand,
    warrantyEndDate: warrantyInfo.endDate,
    warrantyStatus: warrantyInfo.status,
    isExpired: warrantyInfo.status === 'expired',
    seller: asset.seller,
    invoiceNumber: asset.invoiceNumber,
    customerCareNumber: asset.customerCareNumber,
    claimInstructions: asset.claimInstructions,
    serviceHistory: asset.serviceHistory || [],
    attachedDocuments: docs,
    missingFlags,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmbeddedImageItem {
  title: string;
  dataUri: string;
}

export function buildClaimPacketHtml(params: {
  asset: Asset;
  checklist: ClaimChecklistData;
  issueDescription: string;
  notes?: string;
  problemPhotos: EmbeddedImageItem[];
  attachedDocImages: EmbeddedImageItem[];
  videoAttachmentNames?: string[];
  pdfAttachmentNames?: string[];
  generatedAt: string;
}): string {
  const {
    checklist,
    issueDescription,
    notes,
    problemPhotos,
    attachedDocImages,
    videoAttachmentNames = [],
    pdfAttachmentNames = [],
    generatedAt,
  } = params;

  const row = (label: string, val?: string | null) =>
    val
      ? `<tr><td class="lbl">${escapeHtml(label)}</td><td class="val">${escapeHtml(val)}</td></tr>`
      : '';

  const serviceRows =
    checklist.serviceHistory.length > 0
      ? checklist.serviceHistory
          .map(
            (s) => `
          <tr>
            <td>${escapeHtml(formatIndianDate(s.date))}</td>
            <td>${escapeHtml(s.serviceProvider)}</td>
            <td>${escapeHtml(s.workPerformed)}${s.partsReplaced ? `<br/><small>Parts: ${escapeHtml(s.partsReplaced)}</small>` : ''}</td>
            <td>${escapeHtml(formatINR(s.cost))}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="4" class="muted">No previous service records.</td></tr>`;

  const problemPhotoBlocks = problemPhotos
    .map(
      (p) => `
      <div class="img-box">
        <div class="img-caption">${escapeHtml(p.title)}</div>
        <img src="${p.dataUri}" />
      </div>`
    )
    .join('');

  const docImageBlocks = attachedDocImages
    .map(
      (d) => `
      <div class="img-box">
        <div class="img-caption">${escapeHtml(d.title)}</div>
        <img src="${d.dataUri}" />
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #1f2937; padding: 24px; line-height: 1.45; }
    .header { border-bottom: 2px solid #1A73E8; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
    .brand { font-size: 20px; font-weight: 700; color: #1A73E8; }
    .subtitle { font-size: 12px; color: #6b7280; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.5px; color: #1A73E8; margin: 18px 0 8px; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 13px; }
    td, th { padding: 6px 8px; border-bottom: 1px solid #f3f4f6; text-align: left; vertical-align: top; }
    th { background: #f9fafb; font-weight: 600; color: #374151; }
    .lbl { width: 36%; color: #6b7280; font-weight: 500; }
    .val { font-weight: 600; color: #111827; }
    .issue-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px; font-size: 13px; white-space: pre-wrap; }
    .warn { background: #FEF3C7; border: 1px solid #F59E0B; color: #92400E; padding: 10px 12px; border-radius: 6px; font-size: 12px; margin-bottom: 12px; }
    .img-box { margin: 12px 0; page-break-inside: avoid; }
    .img-caption { font-size: 12px; font-weight: 600; color: #374151; margin-bottom: 4px; }
    img { max-width: 100%; max-height: 460px; border: 1px solid #e5e7eb; border-radius: 4px; }
    .muted { color: #6b7280; font-style: italic; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">Warranty Claim Packet</div>
      <div class="subtitle">Generated by AssetVault • ${escapeHtml(formatIndianDate(generatedAt.split('T')[0]))}</div>
    </div>
  </div>

  ${
    checklist.isExpired
      ? `<div class="warn"><strong>Note:</strong> The recorded warranty for this product has expired (${escapeHtml(checklist.warrantyEndDate ? formatIndianDate(checklist.warrantyEndDate) : 'Expired')}). This claim packet is prepared for goodwill, extended coverage, or service review.</div>`
      : ''
  }

  <h2>Product & Warranty Summary</h2>
  <table>
    ${row('Product Name', checklist.productName)}
    ${row('Brand', checklist.brand)}
    ${row('Model Number', checklist.modelNumber)}
    ${row('Serial Number', checklist.serialNumber)}
    ${row('Purchase Date', checklist.purchaseDate ? formatIndianDate(checklist.purchaseDate) : undefined)}
    ${row('Invoice Number', checklist.invoiceNumber)}
    ${row('Seller / Store', checklist.seller)}
    ${row('Warranty Provider', checklist.warrantyProvider)}
    ${row('Warranty Status', checklist.warrantyStatus.toUpperCase())}
    ${row('Warranty Expiry', checklist.warrantyEndDate ? formatIndianDate(checklist.warrantyEndDate) : undefined)}
    ${row('Customer Care', checklist.customerCareNumber)}
  </table>

  <h2>Issue Description</h2>
  <div class="issue-box">${escapeHtml(issueDescription || 'No issue description provided.')}</div>
  ${notes ? `<p style="font-size:12px;color:#4b5563;"><strong>Claim Notes:</strong> ${escapeHtml(notes)}</p>` : ''}

  <h2>Previous Service History</h2>
  <table>
    <thead>
      <tr><th>Date</th><th>Provider</th><th>Work Performed</th><th>Cost</th></tr>
    </thead>
    <tbody>
      ${serviceRows}
    </tbody>
  </table>

  ${problemPhotos.length > 0 ? `<h2>Problem Photos</h2>${problemPhotoBlocks}` : ''}
  ${
    videoAttachmentNames.length > 0
      ? `<h2>Problem Video Attachments</h2><ul>${videoAttachmentNames.map((v) => `<li>${escapeHtml(v)}</li>`).join('')}</ul>`
      : ''
  }
  ${docImageBlocks ? `<h2>Attached Documents</h2>${docImageBlocks}` : ''}
  ${
    pdfAttachmentNames.length > 0
      ? `<h2>Attached PDF Documents</h2><ul>${pdfAttachmentNames.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
      : ''
  }
</body>
</html>`;
}
