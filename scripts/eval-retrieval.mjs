#!/usr/bin/env node
/**
 * Retrieval evaluation: V1 (keyword searchRequirements) vs V2 (BM25).
 *
 * Discipline: k1/b are tuned ONLY on the development split; the test split is
 * reported with the chosen parameters and never used for tuning.
 * Metrics: hit@5 (any gold chunk/rule in top-5) and MRR (first gold).
 */
import { readFileSync } from 'node:fs';
import { searchRequirements, evidenceIndex, rules, sources } from '../lib/civic/engine.mjs';
import { buildBM25Index, bm25Search } from '../lib/civic/retrieval/bm25.mjs';
import { buildSemanticIndex, semanticSearch } from '../lib/civic/retrieval/semantic.mjs';
import { buildHybridIndex, hybridRetrieve } from '../lib/civic/retrieval/hybrid.mjs';

const dev = JSON.parse(readFileSync(new URL('../tests/fixtures/retrieval-dev.json', import.meta.url)));
const test = JSON.parse(readFileSync(new URL('../tests/fixtures/retrieval-test.json', import.meta.url)));
const chunks = evidenceIndex();

function v1(caseItem) {
  const retrieved = searchRequirements(caseItem.query, 5).map((r) => r.id);
  const gold = caseItem.goldRules;
  const hitIdx = retrieved.findIndex((rid) => gold.includes(rid));
  return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0, retrieved };
}

function v2(caseItem, index) {
  const retrieved = bm25Search(index, caseItem.query, { topK: 5 }).map((s) => s.chunk);
  const goldEvidence = new Set(caseItem.goldEvidence);
  const covers = (chunk) => goldEvidence.has(chunk.evidenceId) || chunk.ruleIds.some((rid) => caseItem.goldRules.includes(rid));
  const hitIdx = retrieved.findIndex(covers);
  return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0, retrieved: retrieved.map((c) => c.evidenceId) };
}

function sem(caseItem, index) {
  const retrieved = semanticSearch(index, caseItem.query, { topK: 5 }).map((s) => s.chunk);
  const goldEvidence = new Set(caseItem.goldEvidence);
  const covers = (chunk) => goldEvidence.has(chunk.evidenceId) || chunk.ruleIds.some((rid) => caseItem.goldRules.includes(rid));
  const hitIdx = retrieved.findIndex(covers);
  return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0, retrieved: retrieved.map((c) => c.evidenceId) };
}

function metrics(runner, data, index) {
  const results = data.map((c) => runner(c, index));
  return {
    n: data.length,
    hitAt5: results.filter((r) => r.hit).length,
    mrr: +(results.reduce((s, r) => s + r.rr, 0) / data.length).toFixed(3),
  };
}

function hyb(caseItem, index) {
  const retrieved = hybridRetrieve(index, caseItem.query, { topK: 5 }).results.map((s) => s.chunk);
  const goldEvidence = new Set(caseItem.goldEvidence);
  const covers = (chunk) => goldEvidence.has(chunk.evidenceId) || chunk.ruleIds.some((rid) => caseItem.goldRules.includes(rid));
  const hitIdx = retrieved.findIndex(covers);
  return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0, retrieved: retrieved.map((c) => c.evidenceId) };
}

const baseIndex = buildBM25Index(chunks, rules, sources);
const semIndex = buildSemanticIndex(chunks, rules, sources);
const hybIndex = buildHybridIndex(chunks, rules, sources);
console.log('=== V1 vs V2 vs V2.5 vs V3(hybrid) ===');
const v1Dev = metrics(v1, dev); const v2Dev = metrics(v2, dev, baseIndex); const semDev = metrics(sem, dev, semIndex); const hybDev = metrics(hyb, dev, hybIndex);
const v1Test = metrics(v1, test); const v2Test = metrics(v2, test, baseIndex); const semTest = metrics(sem, test, semIndex); const hybTest = metrics(hyb, test, hybIndex);
console.log('dev :', JSON.stringify({ v1: v1Dev, v2: v2Dev, semantic: semDev, hybrid: hybDev }));
console.log('test:', JSON.stringify({ v1: v1Test, v2: v2Test, semantic: semTest, hybrid: hybTest }));
const hybMmr = (c) => {
  const r = hybridRetrieve(hybIndex, c.query, { topK: 5, mmr: true }).results;
  const i = r.findIndex((s) => c.goldEvidence.includes(s.evidenceId) || s.chunk.ruleIds.some((x) => c.goldRules.includes(x)));
  return { hit: i >= 0, rr: i >= 0 ? 1 / (i + 1) : 0 };
};
const hybMmrTest = metrics(hybMmr, test);
console.log('hybrid+MMR test:', JSON.stringify(hybMmrTest));
console.log('\nsemantic provider:', semIndex.provider.id, 'dims', semIndex.provider.dimensions);

console.log('\n=== k1/b sweep (DEV ONLY) ===');
const grid = [];
for (const k1 of [0.9, 1.2, 1.5, 2.0]) for (const b of [0.5, 0.6, 0.75, 0.9]) {
  const idx = buildBM25Index(chunks, rules, sources, { k1, b });
  const m = metrics(v2, dev, idx);
  grid.push({ k1, b, hit: m.hitAt5, mrr: m.mrr });
}
grid.sort((a, b) => b.hit - a.hit || b.mrr - a.mrr);
for (const row of grid) console.log(`k1=${row.k1} b=${row.b} hit@5=${row.hit}/20 mrr=${row.mrr}`);
console.log('\nchosen by dev sweep:', JSON.stringify(grid[0]));

console.log('\n=== per-case misses (test, chosen params) ===');
for (const c of test) {
  const r = v2(c, baseIndex);
  if (!r.hit) console.log(c.id, c.language, JSON.stringify(c.query), '->', r.retrieved.join(','));
}
