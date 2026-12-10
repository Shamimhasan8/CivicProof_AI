/**
 * Compound-query handling suite: multilingual intent detection across
 * Bengali, English, Banglish and mixed text, decomposition of multi-intent
 * queries into per-intent evidence groups, and single-intent behavior.
 */
import { evidenceIndex, rules, sources } from '../../lib/civic/engine.mjs';
import { buildHybridIndex, retrieveCompound } from '../../lib/civic/retrieval/hybrid.mjs';
import { detectIntent } from '../../lib/civic/intent.mjs';

const has = (results, gold) => results.some((r) => gold.includes(r.evidenceId) || r.chunk.ruleIds.some((x) => gold.includes(x)));

export function run(add) {
  const index = buildHybridIndex(evidenceIndex(), rules, sources);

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
  const bnCompound = retrieveCompound(index, 'আমার পাসপোর্ট হারিয়ে গেছে, আবার নাম সংশোধনও করতে চাই');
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

  const blCompound = retrieveCompound(index, 'passport harai geche ar nam correction o lagbe');
  add('CMP-11', 'compound queries', true,
    blCompound.compound && blCompound.groups.map((g) => g.intent).join('+') === 'lost-passport+correction',
    'Banglish compound query decomposes');

  const gdMarriage = retrieveCompound(index, 'GD এবং বিবাহ সনদ দুটোই লাগবে কি');
  add('CMP-12', 'compound queries', true,
    gdMarriage.compound && gdMarriage.groups.map((g) => g.intent).sort().join('+') === 'gd+marriage',
    'gd + marriage compound');

  const grsGd = retrieveCompound(index, 'কোথায় অভিযোগ করব আর জিডি লাগবে কি');
  add('CMP-13', 'compound queries', true,
    grsGd.compound && grsGd.groups.map((g) => g.intent).sort().join('+') === 'gd+grievance',
    'grievance + gd compound');

  // Single-intent queries stay single and complete.
  const single = retrieveCompound(index, 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে');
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
  const rejected = retrieveCompound(index, 'x'.repeat(2001));
  add('CMP-17', 'compound queries', true,
    rejected.groups.length === 1 && rejected.groups[0].results.length === 0,
    'invalid query yields empty groups');
  const piiCompound = retrieveCompound(index, 'amar NID: 1998745612345 ar passport hariye geche');
  add('CMP-18', 'compound queries', true,
    piiCompound.meta.redactionCounts.ID >= 1 && !JSON.stringify(piiCompound).includes('1998745612345'),
    'compound path redacts personal data before retrieval');
}
