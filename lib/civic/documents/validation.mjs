/**
 * File validation for browser-local document processing. Trust nothing about
 * declared names or MIME types: full magic-byte signature checks come first,
 * then bounded resource limits before any decoding or OCR work. Embedded PDF
 * scripts are never executed (pdf.js runs with isEvalSupported=false).
 */

export const FILE_LIMITS = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  minImageDimension: 50,
  maxMegapixels: 40,
  maxPdfPages: 5,
  maxExtractedChars: 40000,
  maxCanvasSide: 8192,
});

export const ALLOWED_MIME = Object.freeze(['image/png', 'image/jpeg', 'application/pdf', 'text/plain']);

/**
 * Magic-byte signature. Never trust the declared MIME or extension alone.
 * @param {Uint8Array} bytes first bytes of the file
 * @returns {'png'|'jpeg'|'pdf'|'unknown'}
 */
export function signatureOf(bytes) {
  if (!bytes || bytes.length < 4) return 'unknown';
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  return 'unknown';
}

const MIME_TO_SIGNATURE = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'application/pdf': 'pdf' };

/**
 * Validate a document input against signature, MIME, size, and resource
 * bounds. Returns an honest report; callers surface the error verbatim.
 * @param {{mime:string, size:number, bytes:Uint8Array, dimensions?:{width:number,height:number}, pdfPages?:number, extractedChars?:number}} input
 * @returns {{ok:boolean, error?:string, notes:string[]}}
 */
export function validateFileInput(input) {
  const notes = [];
  if (!input || typeof input !== 'object') return { ok: false, error: 'No file provided.', notes };
  if (!ALLOWED_MIME.includes(input.mime)) {
    return { ok: false, error: 'Supported: PNG, JPEG, PDF, TXT.', notes };
  }
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false, error: 'Empty file.', notes };
  if (input.size > FILE_LIMITS.maxBytes) {
    return { ok: false, error: 'Use a file smaller than 8 MB.', notes };
  }
  const sig = signatureOf(input.bytes);
  const expected = MIME_TO_SIGNATURE[input.mime];
  if (expected && sig !== expected) {
    return { ok: false, error: 'The file content does not match its declared type.', notes };
  }
  if (input.mime === 'text/plain' && sig === 'pdf') {
    return { ok: false, error: 'A PDF was renamed to .txt — rejected by signature check.', notes };
  }
  if (input.dimensions) {
    const { width, height } = input.dimensions;
    if (width * height > FILE_LIMITS.maxMegapixels * 1_000_000) {
      return { ok: false, error: `Image is too large for local processing (over ${FILE_LIMITS.maxMegapixels} megapixels).`, notes };
    }
    if (width < FILE_LIMITS.minImageDimension || height < FILE_LIMITS.minImageDimension) {
      return { ok: false, error: 'Image is too small to contain a readable synthetic document.', notes };
    }
    if (width > FILE_LIMITS.maxCanvasSide || height > FILE_LIMITS.maxCanvasSide) {
      return { ok: false, error: 'Image dimensions exceed the local processing canvas limit.', notes };
    }
  }
  if (Number.isFinite(input.pdfPages) && input.pdfPages > FILE_LIMITS.maxPdfPages) {
    return { ok: false, error: `Maximum ${FILE_LIMITS.maxPdfPages} PDF pages.`, notes };
  }
  if (Number.isFinite(input.extractedChars) && input.extractedChars > FILE_LIMITS.maxExtractedChars) {
    return { ok: false, error: `Extracted text exceeds ${FILE_LIMITS.maxExtractedChars} characters.`, notes };
  }
  notes.push('signature:' + sig);
  return { ok: true, notes };
}
