/**
 * Retrieval evaluation suite: V1 (keyword searchRequirements) vs V2 (BM25 over
 * the evidence corpus). Metrics are pinned to the measured values on the
 * versioned fixtures; any registry or retriever change must re-measure and
 * consciously update them. k1/b tuning used the dev split only (the dev sweep
 * was flat across the grid, so the standard defaults k1=1.2, b=0.75 were
 * retained — no test-split tuning was performed).
 */
import { readFileSync } from 'node:fs';
import { searchRequirements, evidenceIndex, rules, sources } from '../../lib/civic/engine.mjs';
import { buildBM25Index, bm25Search } from '../../lib/civic/retrieval/bm25.mjs';

const dev = JSON.parse(readFileSync(new URL('../../tests/fixtures/retrieval-dev.json', import.meta.url)));
const test = JSON.parse(readFileSync(new URL('../../tests/fixtures/retrieval-test.json', import.meta.url)));

function v1Run(caseItem) {
  const retrieved = searchRequirements(caseItem.query, 5).map((r) => r.id);
  const hitIdx = retrieved.findIndex((rid) => caseItem.goldRules.includes(rid));
  return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0 };
}
function v2Run(caseItem, index) {
  const retrieved = bm25Search(index, caseItem.query, { topK: 5 }).map((s) => s.chunk);
  const goldEvidence = new Set(caseItem.goldEvidence);
  const covers = (c) => goldEvidence.has(c.evidenceId) || c.ruleIds.some((rid) => caseItem.goldRules.includes(rid));
  const hitIdx = retrieved.findIndex(covers);
  return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0 };
}
function metrics(run, data, index) {
  const rs = data.map((c) => run(c, index));
  const mrr = +(rs.reduce((s, r) => s + r.rr, 0) / data.length).toFixed(3);
  return { hit: rs.filter((r) => r.hit).length, mrr };
}

export function run(add) {
  const index = buildBM25Index(evidenceIndex(), rules, sources);
  const v1Dev = metrics(v1Run, dev);
  const v2Dev = metrics(v2Run, dev, index);
  const v1Test = metrics(v1Run, test);
  const v2Test = metrics(v2Run, test, index);

  add('RET-01', 'retrieval evaluation', '20/20 · 0.963', `${v2Dev.hit}/20 · ${v2Dev.mrr}`,
    'V2 BM25 dev hit@5/MRR (measured; k1=1.2 b=0.75, dev-tuned only)');
  add('RET-02', 'retrieval evaluation', '19/20 · 0.808', `${v1Dev.hit}/20 · ${v1Dev.mrr}`,
    'V1 keyword dev baseline');
  add('RET-03', 'retrieval evaluation', true, v2Dev.hit > v1Dev.hit && v2Dev.mrr > v1Dev.mrr,
    'V2 beats V1 on dev (measured improvement)');
  add('RET-04', 'retrieval evaluation', '17/20 · 0.775', `${v1Test.hit}/20 · ${v1Test.mrr}`,
    'V1 keyword test baseline');
  add('RET-05', 'retrieval evaluation', '19/20 · 0.95', `${v2Test.hit}/20 · ${v2Test.mrr}`,
    'V2 BM25 test hit@5/MRR — improvement over V1');
  add('RET-06', 'retrieval evaluation', true, v2Test.hit > v1Test.hit,
    'V2 beats V1 on the held-out test split');

  // Known, documented miss: Bengali morphological variant not covered by the
  // alias dictionary. Fixing it now would be tuning against test labels; it is
  // recorded and deferred to the next development cycle.
  const miss = test.find((c) => c.id === 'test-06');
  add('RET-07', 'retrieval evaluation', false, v2Run(miss, index).hit,
    'documented miss: “নাম ঠিক করার নিয়ম” (morphological gap) — not patched on the test split');

  // Grievance query has no rule mapping: V1 structurally cannot retrieve it,
  // V2 reaches the GRS evidence chunk.
  const grs = test.find((c) => c.id === 'test-20');
  add('RET-08', 'retrieval evaluation', true, !v1Run(grs).hit && v2Run(grs, index).hit,
    'evidence-corpus retrieval reaches non-rule guidance (GRS) that rule-only V1 cannot');

  // Determinism and input safety.
  const a = JSON.stringify(bm25Search(index, 'হারানো পাসপোর্ট', { topK: 5 }).map((s) => s.evidenceId));
  const b = JSON.stringify(bm25Search(index, 'হারানো পাসপোর্ট', { topK: 5 }).map((s) => s.evidenceId));
  add('RET-09', 'retrieval determinism', true, a === b && a.length > 2, 'identical queries rank identically');
  add('RET-10', 'retrieval determinism', '[]', JSON.stringify(bm25Search(index, '   ', { topK: 5 })),
    'whitespace query returns nothing');
  add('RET-11', 'retrieval determinism', '[]', JSON.stringify(bm25Search(index, 'x'.repeat(2001), { topK: 5 })),
    'oversized query returns nothing');

  // Scope filtering: an MRP-scoped query with the e-Passport service filter
  // cannot return the MRP timeline chunk.
  const scoped = bm25Search(index, 'MRP কত দিনে পাওয়া যায়', { topK: 5, services: ['passport_reissue'] });
  add('RET-12', 'retrieval determinism', true, scoped.every((s) => s.chunk.service !== 'passport_reissue_mrp'),
    'service scope filter excludes out-of-scope evidence');

  // Every score is a positive, finite relevance signal — not a probability of
  // legal correctness.
  const scored = bm25Search(index, 'lost passport GD', { topK: 28 });
  add('RET-13', 'retrieval determinism', true,
    scored.length > 0 && scored.every((s) => Number.isFinite(s.score) && s.score > 0),
    'BM25 scores are finite positive relevance signals');
  return {
    v1Dev: { system: 'v1-keyword', ...v1Dev },
    v2Dev: { system: 'v2-bm25', ...v2Dev },
    v1Test: { system: 'v1-keyword', ...v1Test },
    v2Test: { system: 'v2-bm25', ...v2Test },
  };
}
