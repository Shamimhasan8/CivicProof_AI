/**
 * Structured AI output: schema, parsing, and claim-level validation.
 *
 * The model must answer in a fixed JSON shape. After parsing, every claim is
 * validated against the evidence that was actually provided:
 *   - citations must exist and must have been in the retrieval context;
 *   - claim text must be lexically grounded in the cited passages
 *     (deterministic overlap over the full indexed text, plus a one-way
 *     negation check);
 *   - claims that fail validation are marked, not silently kept;
 *   - the deterministic engine result is authoritative — if the model output
 *     contradicts an engine abstention, the engine wins.
 */
import { z } from 'zod';
import { tokenize, normalizeForSearch, NEGATION_WORDS } from '../lang.mjs';
import { evidenceText } from '../retrieval/bm25.mjs';

export const AnswerSchema = z.object({
  answer: z.string().min(1).max(2500),
  claims: z.array(z.object({
    text: z.string().min(1).max(500),
    evidenceIds: z.array(z.string().regex(/^EV-[A-Z]\d{2}$/)).max(6),
    verdict: z.enum(['supported', 'unavailable', 'contradicted']),
  })).min(0).max(8),
  confidence: z.enum(['high', 'medium', 'low']),
  clarificationQuestions: z.array(z.string().max(300)).max(4),
  language: z.enum(['bn', 'en', 'banglish', 'mixed']),
});

/**
 * Robust JSON extraction from model output: strips code fences and returns
 * the first balanced JSON object. Throws when nothing parses.
 */
export function extractJSON(text) {
  const raw = String(text ?? '').replace(/```(?:json)?/gi, '').trim();
  const start = raw.indexOf('{');
  if (start < 0) throw new Error('No JSON object in model output');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (ch === '{') depth++;
    if (ch === '}') {
      depth--;
      if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
    }
  }
  throw new Error('Unbalanced JSON in model output');
}

function containsNegation(tokens) {
  return NEGATION_WORDS.some((w) => tokens.includes(normalizeForSearch(w)));
}

/**
 * Validate one claim against the provided evidence chunks.
 * @param {{text:string, evidenceIds:string[]}} claim
 * @param {Object[]} contextChunks chunks actually given to the model
 * @param {Map<string,Object>} rulesById
 * @param {Map<string,Object>} sourcesById
 * @returns {{text:string, evidenceIds:string[], verdict:string, validation:'valid'|'invalid-citation'|'ungrounded'|'negation-mismatch', evidenceIds:string[]}}
 */
export function validateClaim(claim, contextChunks, rulesById, sourcesById) {
  const validIds = new Set(contextChunks.map((c) => c.evidenceId));
  const cited = (claim.evidenceIds || []).filter((id) => validIds.has(id));
  const unknownCitations = (claim.evidenceIds || []).filter((id) => !validIds.has(id));
  if (!cited.length) {
    return { text: claim.text, evidenceIds: [], verdict: claim.verdict || 'unavailable', validation: 'invalid-citation', unknownCitations };
  }
  const claimTokens = tokenize(normalizeForSearch(claim.text)).filter((t) => t.length > 2);
  const groundedTokens = new Set();
  const passageHasNegation = [];
  for (const id of cited) {
    const chunk = contextChunks.find((c) => c.evidenceId === id);
    const docTokens = tokenize(normalizeForSearch(evidenceText(chunk, rulesById, sourcesById)));
    for (const t of claimTokens) if (docTokens.includes(t)) groundedTokens.add(t);
    passageHasNegation.push(containsNegation(docTokens));
  }
  const coverage = claimTokens.length ? groundedTokens.size / claimTokens.length : 0;
  const claimNegated = containsNegation(claimTokens);
  const passagesNegated = passageHasNegation.some(Boolean);
  if (claimNegated !== passagesNegated && (claimNegated || passagesNegated)) {
    return { text: claim.text, evidenceIds: cited, verdict: claim.verdict || 'unavailable', validation: 'negation-mismatch', coverage: +coverage.toFixed(3), unknownCitations };
  }
  if (coverage < 0.2) {
    return { text: claim.text, evidenceIds: cited, verdict: claim.verdict || 'unavailable', validation: 'ungrounded', coverage: +coverage.toFixed(3), unknownCitations };
  }
  return { text: claim.text, evidenceIds: cited, verdict: claim.verdict || 'supported', validation: 'valid', coverage: +coverage.toFixed(3), unknownCitations };
}

/**
 * Validate a full parsed answer. Returns claims with validation marks and an
 * overall assessment used by the gate.
 */
export function validateAnswer(parsed, contextChunks, rulesById, sourcesById) {
  const claims = (parsed.claims || []).map((c) => validateClaim(c, contextChunks, rulesById, sourcesById));
  const supported = claims.filter((c) => c.validation === 'valid');
  const invalid = claims.filter((c) => c.validation !== 'valid');
  return {
    claims,
    supportedCount: supported.length,
    invalidCount: invalid.length,
    invalidCitations: claims.flatMap((c) => c.unknownCitations || []),
  };
}
