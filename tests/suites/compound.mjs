/**
 * Compound-query handling suite: multilingual intent detection across
 * Bengali, English, Banglish and mixed text, decomposition of multi-intent
 * queries into per-intent evidence groups, single-intent behavior, and the
 * assistant-level per-subquestion evaluation (no model call, no cross-part
 * support).
 */
import { evidenceIndex, rules, sources } from '../../lib/civic/engine.mjs';
import { buildHybridIndex, retrieveCompound } from '../../lib/civic/retrieval/hybrid.mjs';
import { detectIntent } from '../../lib/civic/intent.mjs';
import { answerQuery } from '../../lib/civic/ai/generate.mjs';

const has = (results, gold) => results.some((r) => gold.includes(r.evidenceId) || r.chunk.ruleIds.some((x) => gold.includes(x)));
const LIVEABLE = { enabled: true, provider: 'zai', chatModel: 'glm-4-plus', embeddingModel: 'x', timeoutMs: 5000, maxOutputTokens: 400, limits: { maxRequestsPerSession: 10, maxRequestsPerIp: 20, dailyBudget: 500 } };

export async function run(add) {
  const index = await buildHybridIndex(evidenceIndex(), rules, sources);

  // Multilingual intent detection.
  add('CMP-01', 'intent detection', true,
    detectIntent('পাসপোর্ট হারিয়ে গেছে').intents[0]?.intent === 'lost-passport', 'Bengali');
  add('CMP-02', 'intent detection', true,
    detectIntent('lost passport documents').intents[0]?.intent === 'lost-passport', 'English');
  add('CMP-03', 'intent detection', true,
    detectIntent('amar passport hariye geche').intents[0]?.intent === 'lost-passport', 'Banglish');
  add('CMP-04', 'intent detection', true,
    detectIntent('নাম সংশোধন করতে চাই').intents[0]?.intent === 'correction', 'correction intent');
  add('CMP-05', 'intent detection', true,
    detectIntent('কত দিন সময় লাগবে').intents[0]?.intent === 'timeline', 'timeline intent');
  add('CMP-06', 'intent detection', true,
    detectIntent('হাতে লেখা আবেদন কি চলবে').intents[0]?.intent === 'handwritten', 'handwritten intent');
  add('CMP-07', 'intent detection', true,
    detectIntent('koto din lage').intents[0]?.intent === 'timeline', 'Banglish timeline');

  // Compound decomposition across scripts.
  const bnCompound = await retrieveCompound(index, 'আমার পাসপোর্ট হারিয়ে গেছে, আবার নাম সংশোধনও করতে চাই');
  add('CMP-08', 'compound queries', true,
    bnCompound.compound && bnCompound.groups.length === 2 &&
    bnCompound.groups.map((g) => g.intent).join('+') === 'lost-passport+correction',
    'Bengali compound query decomposes into lost-passport + correction');
  add('CMP-09', 'compound queries', true,
    has(bnCompound.groups.find((g) => g.intent === 'lost-passport').results, ['R13', 'EV-D08']),
    'lost-passport group carries the GD evidence');
  add('CMP-10', 'compound queries', true,
    has(bnCompound.groups.find((g) => g.intent === 'correction').results, ['R14', 'EV-D10']),
    'correction group carries the correction-circular evidence');

  const blCompound = await retrieveCompound(index, 'passport harai geche ar nam correction o lagbe');
  add('CMP-11', 'compound queries', true,
    blCompound.compound && blCompound.groups.map((g) => g.intent).join('+') === 'lost-passport+correction',
    'Banglish compound query decomposes');

  const gdMarriage = await retrieveCompound(index, 'GD এবং বিবাহ সনদ দুটোই লাগবে কি');
  add('CMP-12', 'compound queries', true,
    gdMarriage.compound && gdMarriage.groups.map((g) => g.intent).sort().join('+') === 'gd+marriage',
    'gd + marriage compound');

  const grsGd = await retrieveCompound(index, 'কোথায় অভিযোগ করব আর জিডি লাগবে কি');
  add('CMP-13', 'compound queries', true,
    grsGd.compound && grsGd.groups.map((g) => g.intent).sort().join('+') === 'gd+grievance',
    'grievance + gd compound');

  // Single-intent queries stay single and complete.
  const single = await retrieveCompound(index, 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে');
  add('CMP-14', 'compound queries', true,
    !single.compound && single.groups.length === 1 && single.groups[0].intent === 'lost-passport',
    'single-intent query is not split');
  add('CMP-15', 'compound queries', true,
    has(single.groups[0].results, ['R13', 'EV-D08']),
    'single-intent group carries the lost-passport evidence');

  // Structural invariants: groups carry distinct results, all pass through
  // the same redaction + validation pipeline.
  for (const group of bnCompound.groups) {
    add('CMP-16-' + group.intent, 'compound queries', true,
      new Set(group.results.map((r) => r.evidenceId)).size === group.results.length,
      'no duplicated evidence inside a group');
  }
  const rejected = await retrieveCompound(index, 'x'.repeat(2001));
  add('CMP-17', 'compound queries', true,
    rejected.groups.length === 1 && rejected.groups[0].results.length === 0,
    'invalid query yields empty groups');
  const piiCompound = await retrieveCompound(index, 'amar NID: 1998745612345 ar passport hariye geche');
  add('CMP-18', 'compound queries', true,
    piiCompound.meta.redactionCounts.ID >= 1 && !JSON.stringify(piiCompound).includes('1998745612345'),
    'compound path redacts personal data before retrieval');

  // ── Assistant-level per-subquestion evaluation (Phase 1.4) ─────────────
  // The model must never be called for compound queries; each sub-question is
  // evaluated independently, and a supported part cannot support the whole.
  const NEVER = () => { throw new Error('model must not be called for compound queries'); };
  const cqa = await answerQuery(
    'Amar passport hariye geche, NID er nam mile na, bank statement lagbe?',
    {},
    { config: LIVEABLE, call: NEVER }
  );
  add('CQA-01', 'assistant compound evaluation', 'compound', cqa.mode,
    'compound question takes the deterministic per-subquestion path (no model call)');
  const intentsFound = cqa.subFindings.map((f) => f.intent);
  add('CQA-02', 'assistant compound evaluation', true,
    intentsFound.includes('lost-passport') && intentsFound.includes('correction') && intentsFound.includes('unsupported-demand'),
    'lost passport, name discrepancy, and bank-statement demand are each evaluated separately');
  add('CQA-03', 'assistant compound evaluation', true,
    cqa.subFindings.find((f) => f.intent === 'unsupported-demand').findingStatus === 'ABSTAIN' &&
    cqa.subFindings.find((f) => f.intent === 'correction').findingStatus === 'ABSTAIN',
    'the bank-statement demand and the unconfirmed correction explicitly abstain');
  add('CQA-04', 'assistant compound evaluation', true,
    cqa.subFindings.find((f) => f.intent === 'lost-passport').evidenceIds.includes('EV-D08') || cqa.subFindings.find((f) => f.intent === 'lost-passport').evidenceIds.includes('EV-I13'),
    'the lost-passport sub-question carries its GD evidence');
  add('CQA-05', 'assistant compound evaluation', 'NEEDS_REVIEW', cqa.findingStatus,
    'a supported sub-question does not make the whole answer supported (worst-part status)');
  const cqaJson = JSON.stringify(cqa);
  add('CQA-06', 'assistant compound evaluation', true,
    !cqaJson.includes('No published official instruction') && !cqaJson.includes('কোনো প্রকাশিত সরকারি নির্দেশনা নেই'),
    'abstention language is scoped to CivicProof\u2019s collection, never absolute (checked in both languages)');
  const singleAnswer = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', { lost: true }, { config: LIVEABLE, call: NEVER });
  add('CQA-07', 'assistant compound evaluation', true,
    singleAnswer.mode !== 'compound' && singleAnswer.mode !== 'gated',
    'single-intent queries still use the normal (model-capable) path');
}
