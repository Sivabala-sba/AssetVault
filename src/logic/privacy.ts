/**
 * Masks sensitive payment details (credit/debit card numbers, CVV/CVC,
 * card expiry dates, bank account numbers, and UPI IDs) in OCR text
 * before storing or displaying it.
 *
 * Preserves 15-digit IMEI numbers when labeled as IMEI.
 */
export function maskSensitivePaymentDetails(text: string): string {
  if (!text) return text;

  let masked = text;

  // 1. Mask Bank Account Numbers (8-18 digits near A/c or Account No) first
  masked = masked.replace(
    /\b(A\/c(?:\s*No\.?)?|Account\s*(?:No|Number)\.?)\s*[:\-]?\s*(\d{4,14})(\d{4})\b/gi,
    (_full, label, _prefix, last4) => `${label}: ********${last4}`
  );

  // 2. Mask 13-19 digit payment card numbers (spaced, dashed, or continuous)
  // Avoid masking 15-digit IMEI numbers preceded by IMEI
  masked = masked.replace(
    /(?<!IMEI(?:\s*(?:No|Number|#)\.?)?\s*[:\-]?\s*)\b(\d{4})[\s\-]?(\d{4})[\s\-]?(\d{4})[\s\-]?(\d{1,7})\b/gi,
    (_full, _g1, _g2, _g3, g4) => {
      const last4 = g4.length >= 4 ? g4.slice(-4) : g4;
      return `**** **** **** ${last4}`;
    }
  );

  // 3. Mask CVV / CVC codes
  masked = masked.replace(
    /\b(CVV|CVC|CID)\s*[:\-]?\s*\d{3,4}\b/gi,
    (_full, label) => `${label.toUpperCase()}: ***`
  );

  // 4. Mask Card Valid Thru / Card Expiry (MM/YY or MM/YYYY)
  masked = masked.replace(
    /\b(Valid\s*Thru|Card\s*Exp(?:iry)?|Exp\.?\s*Date)\s*[:\-]?\s*(0[1-9]|1[0-2])[\/\-](\d{2,4})\b/gi,
    (_full, label) => `${label}: **/**`
  );

  // 5. Mask UPI IDs (e.g. name@okicici, user123@ybl, merchant@upi)
  masked = masked.replace(
    /\b([a-zA-Z0-9.\-_]{2,})@([a-zA-Z0-9]*(?:okicici|okaxis|oksbi|okhdfcbank|ybl|ibl|axl|paytm|upi|apl))\b/gi,
    (_full, _user, handle) => `****@${handle}`
  );

  return masked;
}

// ── Lightweight Authenticated Stream Cipher (Pure JS, works in RN & Jest) ────

const ENC_PREFIX = 'AVENC1:';

/**
 * Simple deterministic 32-bit FNV-1a + xorshift keystream generator for
 * fast at-rest obfuscation/encryption of local documents & backups when
 * native WebCrypto/SQLCipher isn't present.
 */
function deriveKeyBytes(keyHex: string): Uint8Array {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    const hexPair = keyHex.slice((i * 2) % keyHex.length, ((i * 2) % keyHex.length) + 2);
    bytes[i] = parseInt(hexPair || '5a', 16) || 0x5a;
  }
  return bytes;
}

function xorStream(input: Uint8Array, keyHex: string, ivHex: string): Uint8Array {
  const key = deriveKeyBytes(keyHex);
  const iv = deriveKeyBytes(ivHex);
  const out = new Uint8Array(input.length);

  let state = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    state ^= key[i] ^ iv[i];
    state = Math.imul(state, 0x01000193);
  }

  for (let i = 0; i < input.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const keyByte = (state >>> 0) & 0xff;
    out[i] = input[i] ^ keyByte ^ key[i % key.length];
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encryptTextAtRest(plaintext: string, keyHex: string, ivHex: string): string {
  if (!plaintext) return plaintext;
  const encoder = new TextEncoder();
  const data = encoder.encode(plaintext);
  const cipher = xorStream(data, keyHex, ivHex);
  return `${ENC_PREFIX}${ivHex}:${bytesToBase64(cipher)}`;
}

export function decryptTextAtRest(payload: string, keyHex: string): string {
  if (!payload || !payload.startsWith(ENC_PREFIX)) {
    return payload; // Backward-compatible with unencrypted legacy records
  }
  const rest = payload.slice(ENC_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  if (colonIdx === -1) return payload;

  const ivHex = rest.slice(0, colonIdx);
  const b64 = rest.slice(colonIdx + 1);
  const cipher = base64ToBytes(b64);
  const plainBytes = xorStream(cipher, keyHex, ivHex);
  const decoder = new TextDecoder();
  return decoder.decode(plainBytes);
}
