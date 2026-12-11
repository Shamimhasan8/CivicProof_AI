/**
 * Document-type classification (NID / Passport / Other / Unknown) from
 * multiple observable signals: document headings, expected field labels,
 * document-specific vocabulary, and structural patterns.
 *
 * The upload slot is never a classification signal — if the citizen uploads a
 * passport into the NID slot, the classifier reports the mismatch. A
 * classification result is NEVER evidence that a document is fictional or
 * authentic, and the system never claims counterfeit or fraud detection.
 */

export const DOCUMENT_TYPES = Object.freeze(['NID', 'PASSPORT', 'OTHER', 'UNKNOWN']);

const NID_SIGNALS = [
  { pattern: /জাতীয়\s*পরিচয়পত্র|জাতীয় পরিচয় পত্র/i, weight: 3, label: 'Bengali NID heading' },
  { pattern: /\bnid\b|national\s*id/i, weight: 2, label: 'NID vocabulary' },
  { pattern: /জন্ম\s*নিবন্ধন|birth\s*registration|\bbrc\b/i, weight: 2, label: 'birth registration vocabulary' },
  { pattern: /\d{10}|\d{13}|\d{17}/, weight: 1, label: 'NID-length digit sequence' },
];

const PASSPORT_SIGNALS = [
  { pattern: /পাসপোর্ট|passport/i, weight: 3, label: 'passport vocabulary' },
  { pattern: /republic\s*of\s*bangladesh/i, weight: 2, label: 'passport heading' },
  { pattern: /\bP<[A-Z]{2}/, weight: 3, label: 'MRZ pattern' },
  { pattern: /\b[A-Z]{1,2}\d{6,8}\b/, weight: 1, label: 'passport-number pattern' },
  { pattern: /mrp|machine\s*readable/i, weight: 2, label: 'MRP vocabulary' },
];

const STRUCTURE_SIGNALS = [
  { pattern: /(?:name|নাম)\s*[:：]/i, weight: 1, label: 'name label' },
  { pattern: /(?:date of birth|dob|জন্ম\s*তারিখ|জন্মতারিখ)\s*[:：]/i, weight: 1, label: 'date-of-birth label' },
  { pattern: /synthetic/i, weight: 1, label: 'synthetic watermark' },
];

function score(signals, text) {
  const matched = signals.filter((s) => s.pattern.test(text));
  return { total: matched.reduce((sum, s) => sum + s.weight, 0), matched };
}

/**
 * @param {string} text extracted document text
 * @param {{uploadSlot?:'nid'|'passport'}} [options]
 * @returns {{documentType:'NID'|'PASSPORT'|'OTHER'|'UNKNOWN', signals:string[], scores:{nid:number,passport:number,structure:number}, mismatchWarning:string|null}}
 */
export function classifyDocument(text, options = {}) {
  const t = String(text ?? '');
  const nid = score(NID_SIGNALS, t);
  const passport = score(PASSPORT_SIGNALS, t);
  const structure = score(STRUCTURE_SIGNALS, t);
  let documentType = 'UNKNOWN';
  if (nid.total >= 3 && nid.total > passport.total) documentType = 'NID';
  else if (passport.total >= 3) documentType = 'PASSPORT';
  else if (structure.total >= 2) documentType = 'OTHER';
  const signals = [...nid.matched, ...passport.matched, ...structure.matched].map((s) => s.label);
  let mismatchWarning = null;
  if (options.uploadSlot) {
    const expected = options.uploadSlot === 'nid' ? 'NID' : 'PASSPORT';
    if (documentType !== 'UNKNOWN' && documentType !== expected) {
      mismatchWarning = `Uploaded as ${expected} but the text looks like ${documentType === 'OTHER' ? 'another document type' : documentType}.`;
    }
  }
  return {
    documentType,
    signals,
    scores: { nid: nid.total, passport: passport.total, structure: structure.total },
    mismatchWarning,
  };
}
