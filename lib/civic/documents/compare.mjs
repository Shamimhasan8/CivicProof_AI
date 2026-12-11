/**
 * Deterministic cross-document comparison with explicit result states.
 *
 * Only corresponding fields are compared (NID name vs passport name, NID DOB
 * vs passport DOB). NID numbers and passport numbers are distinct
 * identifiers: they are NEVER required to match — document numbers are used
 * for document-specific validation and masking only. Spelling and
 * transliteration differences stay visible; fuzzy similarity is never used
 * to automatically merge identities, and a discrepancy is a human-review
 * flag, never a fraud allegation.
 *
 * Result states:
 *  - CONSISTENT     normalized values match (formatting differences only)
 *  - DISCREPANCY    both values present, normalized values differ
 *  - MISSING        one or both values absent
 *  - UNCONFIRMED    a value has not been human-confirmed yet
 *  - AMBIGUOUS      duplicate candidates exist (needs human selection)
 *  - INVALID_FORMAT a value fails its field-format validation (e.g. bad date)
 */
import { normalize, dateKey } from '../engine.mjs';

export const COMPARISON_STATES = Object.freeze(['CONSISTENT', 'DISCREPANCY', 'MISSING', 'UNCONFIRMED', 'AMBIGUOUS', 'INVALID_FORMAT']);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeNameValue(v) {
  return normalize(String(v ?? ''));
}

function normalizeDobValue(v) {
  const key = dateKey(String(v ?? ''));
  return key || null;
}

function dateIsValid(v) {
  const key = normalizeDobValue(v);
  if (!key || !DATE_RE.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Compare one corresponding field pair.
 * @param {{value:string|null, confirmed:boolean, candidates:string[]}} a
 * @param {{value:string|null, confirmed:boolean, candidates:string[]}} b
 * @param {{type:'name'|'dob'}} opts
 */
export function compareField(a, b, opts = {}) {
  const isDate = opts.type === 'dob';
  const formatOk = (v) => (v == null ? true : isDate ? dateIsValid(v) : true);
  if (!formatOk(a?.value) || !formatOk(b?.value)) {
    return { state: 'INVALID_FORMAT', detail: 'A value failed its field-format validation.' };
  }
  if (a?.value == null || b?.value == null) {
    return { state: 'MISSING', detail: 'One or both values are absent.' };
  }
  if (!a.confirmed || !b.confirmed) {
    return { state: 'UNCONFIRMED', detail: 'Both fields must be human-confirmed before authoritative comparison.' };
  }
  if ((a.candidates?.length || 0) > 1 || (b.candidates?.length || 0) > 1) {
    return { state: 'AMBIGUOUS', detail: 'Duplicate candidates exist — a human must select the right one first.' };
  }
  const na = isDate ? normalizeDobValue(a.value) : normalizeNameValue(a.value);
  const nb = isDate ? normalizeDobValue(b.value) : normalizeNameValue(b.value);
  if (na === nb) return { state: 'CONSISTENT', detail: 'Values match after conservative normalization.' };
  return { state: 'DISCREPANCY', detail: 'Values differ — human review required. This is not a fraud allegation.' };
}

/**
 * Compare corresponding fields of two structured extractions. Document
 * numbers are never cross-compared.
 * @param {{fields:Object, confirmed:boolean}} docA
 * @param {{fields:Object, confirmed:boolean}} docB
 */
export function compareDocuments(docA, docB) {
  const fieldOf = (doc, key) => {
    const f = doc?.fields?.[key];
    if (!f) return { value: null, confirmed: false, candidates: [] };
    return { value: f.value ?? null, confirmed: f.confirmed && doc.confirmed !== false, candidates: f.candidates || [] };
  };
  const name = compareField(fieldOf(docA, 'name'), fieldOf(docB, 'name'), { type: 'name' });
  const dob = compareField(fieldOf(docA, 'dob'), fieldOf(docB, 'dob'), { type: 'dob' });
  const summary = [name, dob].some((r) => r.state === 'DISCREPANCY')
    ? 'DISCREPANCY'
    : [name, dob].some((r) => r.state === 'UNCONFIRMED' || r.state === 'AMBIGUOUS' || r.state === 'INVALID_FORMAT')
      ? 'NEEDS_REVIEW'
      : [name, dob].some((r) => r.state === 'MISSING')
        ? 'MISSING'
        : 'CONSISTENT';
  return {
    fields: { name, dob },
    documentNumbersCompared: false,
    summary,
  };
}

/**
 * Minimal finding payload for the assistant: never full identity values.
 * @param {{fields:Object, summary:string}} comparison
 */
export function comparisonForAssistant(comparison) {
  return {
    name_comparison: comparison.fields.name.state,
    dob_comparison: comparison.fields.dob.state,
    fields_confirmed: comparison.fields.name.state !== 'UNCONFIRMED' && comparison.fields.dob.state !== 'UNCONFIRMED',
  };
}
