/**
 * AI assistant suite: structured output, claim/citation validation, the
 * uncertainty and evidence gates, deterministic authority, privacy redaction,
 * rate limits, and a live-inference smoke test when a provider is available.
 *
 * Canned provider outputs are TEST DOUBLES used to exercise the validation
 * machinery with deterministic inputs; they are never presented as runtime
 * AI. The single live smoke case runs only when a real provider initializes
 * in the current environment and is skipped (offline) otherwise.
 */
import { answerQuery } from '../../lib/civic/ai/generate.mjs';
import { extractJSON, validateClaim } from '../../lib/civic/ai/validate.mjs';
import { consumeAIRequest, consumeModelCall, resetLimitsForTest, sharedStoreConfigured } from '../../lib/civic/ai/limits.mjs';
import { evidenceIndex, rules, sources } from '../../lib/civic/engine.mjs';

const OFFLINE = { enabled: false, provider: 'zai', chatModel: 'glm-4-plus', embeddingModel: 'text-embedding-3-small', timeoutMs: 5000, maxOutputTokens: 400, limits: { maxRequestsPerSession: 10, maxRequestsPerIp: 20, dailyBudget: 500 } };
const LIVEABLE = { ...OFFLINE, enabled: true };

const okJSON = (obj) => JSON.stringify(obj);

export async function run(add) {
  // Offline mode: labeled deterministic answer from retrieval.
  const offline = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', {}, { config: OFFLINE });
  add('AI-01', 'ai assistant modes', 'offline', offline.mode, 'no provider configured → labeled offline mode');
  add('AI-02', 'ai assistant modes', true,
    offline.answer.includes('EV-') && offline.evidence.length > 0 && offline.claims.every((c) => c.validation === 'valid'),
    'offline answer quotes retrieved evidence with valid citations');

  // Uncertainty gate: known ungroundable demands never reach a model.
  const gated = await answerQuery('A bank statement for my passport', {}, { config: LIVEABLE, call: () => { throw new Error('must not be called'); } });
  add('AI-03', 'ai assistant gates', 'gated', gated.mode, 'uncertain query abstains deterministically');
  add('AI-04', 'ai assistant gates', 'uncertain-query', gated.gate, 'gate reason recorded');
  add('AI-05', 'ai assistant gates', 'gated', (await answerQuery('', {}, { config: OFFLINE })).mode, 'empty query gated');
  add('AI-06', 'ai assistant gates', 'gated', (await answerQuery('x'.repeat(2001), {}, { config: OFFLINE })).mode, 'oversized query gated');
  const noEvidence = await answerQuery('zzzqqq xyzzy', {}, { config: OFFLINE });
  add('AI-07', 'ai assistant gates', 'no-evidence', noEvidence.gate, 'nothing retrieved → explicit no-evidence gate');

  // Claim-level and citation validation with canned model output (test double).
  const canned = async (messages) => {
    const evidenceIds = [...messages[1].content.matchAll(/EV-[A-Z]\d{2}/g)].map((m) => m[0]);
    const gd = evidenceIds[0] || 'EV-D08';
    return okJSON({
      answer: 'Lost e-Passport cases require the original GD. Unrelated text for the ungrounded claim test.',
      claims: [
        { text: 'হারানো ই-পাসপোর্টের ক্ষেত্রে মূল জিডি (GD) দাখিল করতে হবে', evidenceIds: [gd], verdict: 'supported' },
        { text: 'The office also requires a bank statement in every case', evidenceIds: ['EV-Z99'], verdict: 'supported' },
        { text: 'Quantum entanglement affects passport processing speeds', evidenceIds: [gd], verdict: 'supported' },
      ],
      confidence: 'medium',
      clarificationQuestions: ['Was the loss reported to the police?'],
      language: 'bn',
    });
  };
  const validated = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', { lost: true }, { config: LIVEABLE, call: canned });
  add('AI-08', 'ai claim validation', 'live', validated.mode, 'canned provider output is processed as live structured output');
  add('AI-09', 'ai claim validation', true,
    validated.claims.some((c) => c.validation === 'valid'),
    'a grounded claim with real citation passes validation');
  add('AI-10', 'ai claim validation', true,
    validated.validation.invalidCitations.includes('EV-Z99') || validated.claims.every((c) => !c.evidenceIds.includes('EV-Z99')),
    'fabricated citations are detected and excluded (context now includes lost:true so the valid claim validates fully)');
  add('AI-11', 'ai claim validation', true,
    validated.rejectedClaims.some((c) => c.reason === 'ungrounded'),
    'a claim with no lexical grounding in the cited passage is rejected (text stripped)');

  // Engine authority: the model cannot upgrade a deterministic abstention.
  // (Single-intent query so the model path is exercised; compound queries
  // never reach a model at all.)
  const overconfident = async () => okJSON({
    answer: 'Yes, this is fully supported, bring one copy.',
    claims: [{ text: 'name correction needs the ministry certificate', evidenceIds: ['EV-I16'], verdict: 'supported' }],
    confidence: 'high', clarificationQuestions: [], language: 'en',
  });
  const authority = await answerQuery('name correction procedure', {}, { config: LIVEABLE, call: overconfident });
  add('AI-12', 'ai deterministic authority', 'gated', authority.mode, 'engine abstention cannot be overridden by the model');
  add('AI-13', 'ai deterministic authority', 'engine-authority', authority.gate, 'authority gate recorded');

  // Malformed model output: one retry, then labeled offline fallback.
  const garbage = async () => 'I cannot answer in JSON, sorry!';
  const malformed = await answerQuery('রি-ইস্যুতে কোন পৃষ্ঠা পূরণ করতে হয়', {}, { config: LIVEABLE, call: garbage });
  add('AI-14', 'ai structured output', 'offline', malformed.mode, 'unparseable output falls back deterministically');
  add('AI-15', 'ai structured output', 2, malformed.attempts, 'exactly one retry before fallback');

  // Privacy: the provider only ever sees redacted text.
  let captured = '';
  const capturing = async (messages) => {
    captured = messages[1].content;
    const ids = [...captured.matchAll(/EV-[A-Z]\d{2}/g)].map((m) => m[0]);
    return okJSON({ answer: 'ok', claims: [], confidence: 'low', clarificationQuestions: [], language: 'en' , evidenceIds: ids });
  };
  await answerQuery('পাসপোর্ট হারিয়ে গেছে, ফোন +8801712345678, জন্ম 1998-04-12 — কী কাগজ লাগবে?', {}, { config: LIVEABLE, call: capturing });
  add('AI-16', 'ai privacy', true,
    !captured.includes('01712345678') && !captured.includes('1998-04-12') && captured.includes('[PHONE]') && captured.includes('[DATE]'),
    'phones and dates never reach the provider prompt');

  // JSON extraction robustness.
  add('AI-17', 'ai structured output', { a: 1 }, extractJSON('```json\n{"a": 1}\n```'), 'code fences stripped');
  add('AI-18', 'ai structured output', true, (() => { try { extractJSON('no json here'); return false; } catch { return true; } })(), 'garbage rejected');

  // validateClaim unit behavior on a fabricated citation.
  const chunk = evidenceIndex().find((c) => c.evidenceId === 'EV-D08');
  const rulesById = new Map(rules.map((r) => [r.id, r]));
  const sourcesById = new Map(sources.map((s) => [s.id, s]));
  const badCite = validateClaim({ text: 'GD required', evidenceIds: ['EV-Z99'] }, [chunk], rulesById, sourcesById);
  add('AI-19', 'ai claim validation', 'invalid-citation', badCite.validation, 'citation outside the provided context is rejected');

  // Rate limiting and budget (async: the shared-store path is a network call).
  resetLimitsForTest();
  const limits = { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 3 };
  const seq = [];
  for (let i = 0; i < 3; i++) seq.push(await consumeAIRequest({ sessionId: 's1', ip: 'ip1', limits }));
  add('AI-20', 'ai rate limits', true, seq[0].allowed && seq[1].allowed && !seq[2].allowed,
    'session limit blocks the third request');
  resetLimitsForTest();
  const dayLimits = { maxRequestsPerSession: 10, maxRequestsPerIp: 10, dailyBudget: 3 };
  const day = [];
  for (let i = 1; i <= 4; i++) day.push(await consumeAIRequest({ sessionId: 's' + i, ip: 'ip' + i, limits: dayLimits }));
  add('AI-21', 'ai rate limits', true, day.slice(0, 3).every((r) => r.allowed) && !day[3].allowed,
    'daily budget blocks after exhaustion');
  add('AI-21a', 'ai rate limits', true, !sharedStoreConfigured(),
    'no shared store is configured in this environment — per-instance windows are honestly labeled');

  // Model-call counting: every chat attempt (including retries) is counted,
  // and the budget blocks further calls once exhausted.
  resetLimitsForTest();
  const tinyBudget = { dailyBudget: 2 };
  add('AI-21b', 'ai rate limits', true,
    consumeModelCall(tinyBudget) && consumeModelCall(tinyBudget) && !consumeModelCall(tinyBudget),
    'model calls are counted individually and the budget blocks further calls');
  resetLimitsForTest();

  // Live inference smoke test: runs only where a provider initializes.
  let live;
  try {
    live = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?');
  } catch (err) {
    live = { mode: 'error', error: String(err?.message || err).slice(0, 120) };
  }
  add('AI-22', 'ai live smoke', true, ['live', 'offline'].includes(live.mode),
    'real provider inference runs when available, labeled offline otherwise (no mock is ever used)');
  if (live.mode === 'live') {
    add('AI-23', 'ai live smoke', true,
      live.provider === 'zai' && !!live.chatModel && live.answer.length > 20,
      `LIVE inference: provider=${live.provider} model=${live.chatModel}`);
    add('AI-24', 'ai live smoke', true,
      live.evidence.length > 0 && live.claims.every((c) => !c.evidenceIds || c.evidenceIds.every((id) => live.evidence.some((e) => e.evidenceId === id))),
      'live claims cite only evidence actually retrieved');
    add('AI-25', 'ai live smoke', true, live.engineStatus === 'Conditionally supported' || live.engineStatus === 'Supported by available official guidance',
      'deterministic engine status ships alongside the live answer');
    add('AI-26', 'ai live smoke', true,
      (live.answer.includes('CivicProof') || live.answer.includes("CivicProof's")) && ['SUPPORTED', 'NEEDS_REVIEW', 'ABSTAIN'].includes(live.findingStatus),
      'live answers are deterministically composed (never raw model prose) with an application-computed finding status');
  }
  return { mode: live.mode, provider: live.provider || null, chatModel: live.chatModel || null, cannedValidationExercised: true };
}
