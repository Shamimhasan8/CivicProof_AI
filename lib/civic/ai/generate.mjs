/**
 * Evidence-grounded answer generation.
 *
 * Order of authority: AI understands. Rules evaluate. Evidence supports.
 * Humans decide. The deterministic engine result always ships alongside the
 * model answer; if the model output contradicts an engine abstention, the
 * engine wins and the model text is discarded.
 *
 * Modes (always labeled in the response):
 *  - "live"     real model inference through the configured provider
 *  - "offline"  deterministic answer composed from retrieval (no model call)
 *  - "gated"    deterministic abstention — no model call was made
 */
import { evidenceIndex, rules, sources, checkDemand } from '../engine.mjs';
import { buildHybridIndex, hybridRetrieve } from '../retrieval/hybrid.mjs';
import { redactForInference } from '../privacy.mjs';
import { detectLanguage } from '../lang.mjs';
import { resolveAIConfig, chatCompletion, providerStatus, probeZai } from './provider.mjs';
import { AnswerSchema, extractJSON, validateAnswer } from './validate.mjs';

export const SYSTEM_PROMPT = `You are the CivicProof AI assistant for Bangladesh e-Passport re-issue preparation. You are NOT a government system.

Hard rules:
1. Answer ONLY from the evidence passages provided in the user message. Never use outside knowledge for factual claims about requirements, fees, or procedures.
2. Every factual claim must cite evidence IDs from the provided evidence (format: EV-D01, EV-I13, ...). If the evidence does not support an answer, say what is missing instead of guessing.
3. Never approve or reject a passport application, never determine citizenship or legal eligibility, never authenticate documents, and never allege wrongdoing. You help citizens prepare questions for the passport office.
4. If the query is uncertain, unusual, or the evidence is incomplete, set confidence low and ask up to 3 short clarification questions.
5. Reply in the SAME language as the query (Bengali, English, Romanized Bengali/Banglish, or mixed). Keep the answer under 180 words.
6. Respond with ONLY a valid JSON object, no markdown fences, exactly this shape:
{"answer":"...","claims":[{"text":"...","evidenceIds":["EV-XX-YY"],"verdict":"supported|unavailable|contradicted"}],"confidence":"high|medium|low","clarificationQuestions":["..."],"language":"bn|en|banglish|mixed"}`;

export function buildEvidenceContext(retrieved) {
  return retrieved
    .map((r, i) => `[${i + 1}] ${r.evidenceId} (source ${r.chunk.sourceId}, clause ${r.chunk.clauseReference}, retrieved ${r.chunk.retrievedAt}):\n${r.chunk.originalPassage}`)
    .join('\n\n');
}

function offlineAnswer(query, retrieved, language) {
  const bn = language === 'bn' || language === 'mixed';
  if (!retrieved.length) {
    return bn
      ? 'প্রাপ্ত সরকারি উৎসের মধ্যে এই প্রশ্নের কোনো প্রমাণ পাওয়া যায়নি। অনুমান করা হবে না — পাসপোর্ট অফিসে লিখিতভাবে জানতে অনুরোধ করুন।'
      : 'No passage in the retrieved official evidence matches this question. Nothing is assumed — please ask the passport office in writing.';
  }
  const lines = retrieved.slice(0, 3).map((r) => `${r.evidenceId}: ${r.chunk.originalPassage.slice(0, 180)}${r.chunk.originalPassage.length > 180 ? '…' : ''}`);
  const head = bn
    ? 'বাহ্যিক মডেল উপলব্ধ নয়, তাই নিচে সরাসরি পুনরুদ্ধৃত সরকারি প্রমাণ দেওয়া হলো (নির্ধারিত অফলাইন মোড):'
    : 'No external model is available, so the retrieved official evidence is shown directly (deterministic offline mode):';
  return head + '\n\n' + lines.join('\n\n');
}

let sharedIndex = null;
function getIndex() {
  if (!sharedIndex) sharedIndex = buildHybridIndex(evidenceIndex(), rules, sources);
  return sharedIndex;
}

/**
 * @param {string} query raw citizen question
 * @param {Record<string,unknown>} [context] citizen context (tri-state)
 * @param {{call?:Function, config?:object}} [deps] test injection point; the
 *   injected call is a test double, never presented as runtime AI
 */
export async function answerQuery(query, context = {}, deps = {}) {
  const config = deps.config || resolveAIConfig();
  // 1 — validation
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) {
    return { mode: 'gated', gate: 'invalid-query', answer: 'Enter a question between 1 and 2,000 characters.', claims: [], evidence: [], clarificationQuestions: [], language: 'en', confidence: 'low' };
  }
  // 2 — privacy redaction before anything leaves the pipeline
  const { redacted, counts } = redactForInference(query);
  const language = detectLanguage(query);
  // 3 — deterministic engine result is computed first and stays authoritative
  const engine = checkDemand(query, context || {});
  // 4 — uncertainty gate: known uncertain patterns never reach a model
  if (engine.status === 'Needs official clarification' && /bank statement|bribe|ঘুষ|রাজনৈতিক সুপারিশ|social media|password|cash gift|DNA report|university recommendation/i.test(query)) {
    return {
      mode: 'gated', gate: 'uncertain-query',
      answer: language === 'bn' || language === 'mixed'
        ? 'এই ধরনের দাবির পক্ষে কোনো প্রকাশিত সরকারি নির্দেশনা নেই; অনুমান করা হবে না। অফিসে লিখিতভাবে প্রযোজ্য নির্দেশনা জানতে অনুরোধ করুন।'
        : 'No published official instruction supports this kind of demand; nothing is assumed. Ask the office in writing which instruction applies.',
      claims: [], evidence: [], clarificationQuestions: engine.nextAction ? [engine.nextAction] : [], language, confidence: 'low', engineStatus: engine.status,
    };
  }
  // 5 — retrieval
  const retrieval = hybridRetrieve(getIndex(), redacted, { topK: 4 });
  const evidence = retrieval.results.map((r) => ({ evidenceId: r.evidenceId, sourceId: r.chunk.sourceId, ruleIds: r.chunk.ruleIds, clause: r.chunk.clauseReference, passage: r.chunk.originalPassage, contentHash: r.chunk.contentHash }));
  // 6 — evidence gate: without evidence there is nothing to ground on
  if (!evidence.length) {
    return {
      mode: 'gated', gate: 'no-evidence',
      answer: offlineAnswer(redacted, [], language),
      claims: [], evidence: [], clarificationQuestions: [language === 'bn' ? 'আপনার প্রশ্নটি কি পাসপোর্ট রি-ইস্যু বা সংশোধন সম্পর্কিত? স্পষ্ট করে লিখুন।' : 'Is your question about passport re-issue or correction? Please rephrase specifically.'],
      language, confidence: 'low', engineStatus: engine.status,
    };
  }
  const rulesById = new Map(rules.map((r) => [r.id, r]));
  const sourcesById = new Map(sources.map((s) => [s.id, s]));
  const contextChunks = retrieval.results.map((r) => r.chunk);

  // 7 — provider: live inference, or labeled offline fallback. An injected
  // test call IS the provider for its test (clearly labeled in the suite);
  // otherwise availability follows the real provider probe.
  const status = providerStatus(config);
  let usable = false;
  if (status.available && config.enabled) {
    usable = !!deps.call
      ? true
      : config.provider === 'openai'
        ? !!process.env.OPENAI_API_KEY
        : await probeZai();
  }
  let mode = 'offline';
  let parsed = null;
  let attempts = 0;
  let lastError = '';
  if (usable) {
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `Citizen question (redacted): ${redacted}\n\nEvidence:\n${buildEvidenceContext(retrieval.results)}\n\nDeterministic engine status for this request: ${engine.status}. Do not contradict it.` },
    ];
    const call = deps.call || chatCompletion;
    let retry = 0;
    while (retry < 2 && !parsed) {
      attempts += 1;
      retry += 1;
      try {
        const raw = await call(messages, config);
        parsed = AnswerSchema.parse(extractJSON(raw));
      } catch (err) {
        lastError = String(err?.message || err).slice(0, 160);
        if (retry === 1) {
          messages.push({ role: 'user', content: 'Your previous output was not valid JSON in the required shape. Respond again with ONLY the JSON object.' });
        }
      }
    }
    if (parsed) mode = 'live';
  }

  if (mode === 'offline') {
    // Deterministic offline answer from retrieval; every line is a passage.
    return {
      mode: 'offline',
      answer: offlineAnswer(redacted, retrieval.results, language),
      claims: retrieval.results.slice(0, 3).map((r) => ({
        text: r.chunk.originalPassage.slice(0, 200), evidenceIds: [r.evidenceId], verdict: 'supported', validation: 'valid',
      })),
      evidence, clarificationQuestions: [], language, confidence: 'medium', engineStatus: engine.status,
      redactionCounts: counts, provider: config.provider, attempts, note: 'External model inference unavailable; deterministic retrieval summary only.',
    };
  }

  // 8 — claim-level and citation validation
  const validated = validateAnswer(parsed, contextChunks, rulesById, sourcesById);
  let claims = validated.claims;
  let degraded = false;
  // 9 — deterministic authority: the model may not upgrade an engine abstention
  const engineAbstained = engine.status === 'Needs official clarification';
  const modelClaimsSupported = claims.some((c) => c.validation === 'valid' && c.verdict === 'supported');
  if (engineAbstained && modelClaimsSupported && parsed.confidence === 'high') {
    return {
      mode: 'gated', gate: 'engine-authority',
      answer: offlineAnswer(redacted, retrieval.results, language),
      claims: claims.map((c) => ({ ...c, verdict: 'unavailable' })),
      evidence, clarificationQuestions: parsed.clarificationQuestions || [], language, confidence: 'low', engineStatus: engine.status,
      note: 'The model asserted support the deterministic engine does not have; the engine result is authoritative and the model answer was discarded.',
    };
  }
  // 10 — claims that fail validation are marked and excluded from support
  if (validated.invalidCount > 0) {
    if (validated.supportedCount === 0 && validated.invalidCount === parsed.claims.length && parsed.claims.length > 0) {
      degraded = true;
    }
    claims = claims.filter((c) => c.validation === 'valid' || c.validation === 'ungrounded');
  }
  if (degraded) {
    return {
      mode: 'offline', gate: 'claim-validation',
      answer: offlineAnswer(redacted, retrieval.results, language),
      claims: claims.map((c) => ({ ...c, verdict: 'unavailable' })),
      evidence, clarificationQuestions: [], language, confidence: 'low', engineStatus: engine.status,
      redactionCounts: counts, provider: config.provider, attempts, note: 'Model claims failed evidence validation; deterministic summary used instead. ' + lastError,
    };
  }

  return {
    mode: 'live',
    answer: parsed.answer,
    claims,
    evidence,
    clarificationQuestions: parsed.clarificationQuestions || [],
    language: parsed.language || language,
    confidence: parsed.confidence,
    engineStatus: engine.status,
    redactionCounts: counts,
    provider: config.provider,
    chatModel: config.chatModel,
    attempts,
    validation: { supported: validated.supportedCount, invalid: validated.invalidCount, invalidCitations: validated.invalidCitations },
  };
}
