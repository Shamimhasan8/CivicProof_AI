/**
 * Multilingual intent detection over the passport domain. Deterministic:
 * intents are derived from the versioned alias dictionary (lib/civic/lang.mjs)
 * plus rule mappings — no model inference. A query can match several intents
 * (compound query); the result drives scope filtering, reranking, and (in the
 * assistant pipeline) compound handling.
 */
import { expandQuery } from './lang.mjs';

/** intent → alias concepts, evidence service scope, and mapped rules */
export const INTENT_RULES = [
  { intent: 'lost-passport', concepts: ['lostPassport'], services: ['passport_reissue'], rules: ['R13', 'R07'] },
  { intent: 'correction', concepts: ['nameCorrection', 'dobMismatch', 'informationCorrection'], services: ['passport_reissue'], rules: ['R14', 'R15'] },
  { intent: 'reissue', concepts: ['reissue'], services: ['passport_reissue'], rules: ['R07', 'R15', 'R01'] },
  { intent: 'gd', concepts: ['gd'], services: ['passport_reissue'], rules: ['R13'] },
  { intent: 'timeline', concepts: ['deliveryTimeline'], services: ['passport_reissue_mrp', 'passport_reissue'], rules: ['R18'] },
  { intent: 'noc', concepts: ['govEmployeeNoc'], services: ['passport_reissue'], rules: ['R17'] },
  { intent: 'child-photo', concepts: ['childPhoto'], services: ['passport_reissue'], rules: ['R08'] },
  { intent: 'identity-document', concepts: ['nid', 'brc'], services: ['passport_reissue'], rules: ['R03', 'R09'] },
  { intent: 'marriage', concepts: ['marriage'], services: ['passport_reissue'], rules: ['R11'] },
  { intent: 'divorce', concepts: ['divorce'], services: ['passport_reissue'], rules: ['R12'] },
  { intent: 'adoption', concepts: ['adoption'], services: ['passport_reissue'], rules: ['R05'] },
  { intent: 'dual-citizenship', concepts: ['dualCitizenship'], services: ['passport_reissue'], rules: ['R16'] },
  { intent: 'biometrics', concepts: ['biometrics'], services: ['passport_reissue'], rules: ['R10'] },
  { intent: 'address', concepts: ['addressEvidence'], services: ['passport_reissue'], rules: ['R04'] },
  { intent: 'fee', concepts: ['fee'], services: ['passport_reissue'], rules: ['R02'] },
  { intent: 'handwritten', concepts: ['handwritten'], services: ['passport_reissue'], rules: ['R19'] },
  { intent: 'grievance', concepts: ['grievance'], services: ['grievance'], rules: [] },
];

/**
 * @param {string} query raw citizen query
 * @returns {{language:string, intents:{intent:string, concepts:string[], confidence:'high'|'medium'}[], compound:boolean, services:string[], matchedRules:string[], unmatchedConceptsCount:number}}
 */
export function detectIntent(query) {
  const expansion = expandQuery(query);
  const conceptSet = new Set(expansion.concepts.map((c) => c.concept));
  const intents = [];
  for (const rule of INTENT_RULES) {
    const matched = rule.concepts.filter((c) => conceptSet.has(c));
    if (matched.length) {
      intents.push({
        intent: rule.intent,
        concepts: matched,
        confidence: matched.some((c) => expansion.concepts.find((e) => e.concept === c && e.matchedVariant.length > 3)) ? 'high' : 'medium',
      });
    }
  }
  const services = [...new Set(intents.flatMap((i) => INTENT_RULES.find((r) => r.intent === i.intent)?.services || []))];
  const matchedRules = [...new Set(intents.flatMap((i) => INTENT_RULES.find((r) => r.intent === i.intent)?.rules || []))];
  return {
    language: expansion.language,
    intents,
    compound: intents.length > 1,
    services,
    matchedRules,
    unmatchedConceptsCount: expansion.concepts.length,
  };
}
