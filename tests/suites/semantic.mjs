/**
 * Semantic retrieval suite: provider abstraction, versioned manifest,
 * determinism, honest labeling of the fallback embedder, and measured
 * semantic-only metrics on the labeled retrieval fixtures.
 */
import { readFileSync } from 'node:fs';
import { evidenceIndex, rules, sources } from '../../lib/civic/engine.mjs';
import { searchRequirements } from '../../lib/civic/engine.mjs';
import {
  buildSemanticIndex, semanticSearch, semanticManifest, localEmbed, neuralEmbedder,
  OPENAI_PROVIDER, cosine,
} from '../../lib/civic/retrieval/semantic.mjs';

const dev = JSON.parse(readFileSync(new URL('../../tests/fixtures/retrieval-dev.json', import.meta.url)));
const test = JSON.parse(readFileSync(new URL('../../tests/fixtures/retrieval-test.json', import.meta.url)));

async function metrics(index) {
  const run = async (caseItem) => {
    const retrieved = (await semanticSearch(index, caseItem.query, { topK: 5 })).map((s) => s.chunk);
    const goldEvidence = new Set(caseItem.goldEvidence);
    const covers = (c) => goldEvidence.has(c.evidenceId) || c.ruleIds.some((rid) => caseItem.goldRules.includes(rid));
    const hitIdx = retrieved.findIndex(covers);
    return { hit: hitIdx >= 0, rr: hitIdx >= 0 ? 1 / (hitIdx + 1) : 0 };
  };
  const all = [];
  for (const c of [...dev, ...test]) all.push(await run(c));
  const devOnly = [];
  for (const c of dev) devOnly.push(await run(c));
  const testOnly = [];
  for (const c of test) testOnly.push(await run(c));
  const m = (rs) => ({ hit: rs.filter((r) => r.hit).length, mrr: +(rs.reduce((s, r) => s + r.rr, 0) / rs.length).toFixed(3) });
  return { dev: m(devOnly), test: m(testOnly), all: m(all) };
}

export async function run(add) {
  const index = await buildSemanticIndex(evidenceIndex(), rules, sources);
  const m = await metrics(index);
  const manifest = semanticManifest(index, 'suite');

  // Versioned manifest completeness.
  add('SEM-01', 'semantic manifest', true,
    manifest.modelIdentifier === 'local-hashed-ngram-v1' && manifest.embedderKind === 'fallback' &&
    manifest.dimensions === 1024 && typeof manifest.corpusHash === 'string' && manifest.corpusHash.length > 0 &&
    manifest.chunkCount === index.chunks.length && manifest.chunkIds.length === index.chunks.length &&
    manifest.vectorNormalization.includes('L2') && manifest.similarity === 'cosine' &&
    typeof manifest.preprocessingVersion === 'string' && manifest.preprocessingVersion.includes('NFKC'),
    'manifest records model identifier, kind, dims, SHA-256 corpus fingerprint, chunk ids, normalization, preprocessing version');
  add('SEM-02', 'semantic manifest', true,
    manifest.embedderLabel.includes('NOT neural'),
    'fallback embedder is explicitly labeled as not a neural multilingual model');
  add('SEM-03', 'semantic manifest', true,
    OPENAI_PROVIDER.requiresEnv.includes('OPENAI_API_KEY') && OPENAI_PROVIDER.dimensions === 1536,
    'neural provider declares its credential requirement');

  // Measured semantic-only metrics (pinned; re-measure consciously on change).
  add('SEM-04', 'semantic retrieval metrics', '20/20 · 0.9', `${m.dev.hit}/20 · ${m.dev.mrr}`,
    'dev split, semantic-only (fallback provider, 1024-dim vectors with 0.1 noise floor)');
  add('SEM-05', 'semantic retrieval metrics', '19/20 · 0.95', `${m.test.hit}/20 · ${m.test.mrr}`,
    'test split, semantic-only (fallback provider; re-measured after dimension/precision fix)');

  // Semantic-only already improves on the V1 keyword baseline where it matters.
  const v1TestHits = test.filter((c) => {
    const retrieved = searchRequirements(c.query, 5).map((r) => r.id);
    return retrieved.some((rid) => c.goldRules.includes(rid));
  }).length;
  add('SEM-06', 'semantic retrieval metrics', true, m.test.hit > v1TestHits,
    `semantic-only ${m.test.hit}/20 vs V1 ${v1TestHits}/20 on test`);

  // Determinism: same corpus builds byte-identical vectors; same query ranks identically.
  const other = await buildSemanticIndex(evidenceIndex(), rules, sources);
  const a = index.vectors[0].join(',');
  const b = other.vectors[0].join(',');
  add('SEM-07', 'semantic determinism', true, a === b, 'identical corpus produces identical vectors');
  const q1 = JSON.stringify((await semanticSearch(index, 'amar passport hariye geche', { topK: 5 })).map((s) => s.evidenceId));
  const q2 = JSON.stringify((await semanticSearch(index, 'amar passport hariye geche', { topK: 5 })).map((s) => s.evidenceId));
  add('SEM-08', 'semantic determinism', true, q1 === q2 && q1.length > 2, 'identical queries rank identically');

  // localEmbed is L2-normalized and deterministic.
  const v = localEmbed('lost passport GD হারানো পাসপোর্ট');
  const norm = Math.sqrt(Array.from(v).reduce((s, x) => s + x * x, 0));
  add('SEM-09', 'semantic determinism', true, Math.abs(norm - 1) < 1e-6 && localEmbed('lost passport').join(',') === localEmbed('lost passport').join(','),
    'vectors are L2-normalized and deterministic');
  add('SEM-10', 'semantic determinism', true, Math.abs(cosine(v, v) - 1) < 1e-6, 'cosine of a vector with itself is 1 (within rounding)');

  // Input safety and scope filtering.
  add('SEM-11', 'semantic determinism', '[]', JSON.stringify(await semanticSearch(index, '   ', { topK: 5 })), 'whitespace query returns nothing');
  add('SEM-12', 'semantic determinism', '[]', JSON.stringify(await semanticSearch(index, 'x'.repeat(2001), { topK: 5 })), 'oversized query returns nothing');
  const scoped = await semanticSearch(index, 'MRP কত দিনে পাওয়া যায়', { topK: 5, services: ['passport_reissue'] });
  add('SEM-13', 'semantic determinism', true, scoped.every((s) => s.chunk.service !== 'passport_reissue_mrp'),
    'service scope filter excludes out-of-scope evidence');

  // Embedding contract: one embedder for documents AND queries, always.
  // A neural double that returns the wrong dimensions must be refused at
  // build time; a valid neural double must serve queries through the SAME
  // embedder that built the documents (no hashed/neural mixing).
  let refusedWrongDims = false;
  try {
    await buildSemanticIndex(evidenceIndex(), rules, sources, {
      embedder: neuralEmbedder(async (texts) => texts.map(() => new Float64Array(64)), { id: 'bad-double', dimensions: 1536 }),
    });
  } catch (err) {
    refusedWrongDims = /incompatible|refusing/i.test(String(err?.message));
  }
  add('SEM-14', 'embedding contract', true, refusedWrongDims,
    'a neural embedder returning wrong dimensions is refused at build time');
  let refusedCount = false;
  try {
    await buildSemanticIndex(evidenceIndex(), rules, sources, {
      embedder: neuralEmbedder(async (texts) => texts.slice(1).map(() => new Float64Array(1536)), { id: 'short-double', dimensions: 1536 }),
    });
  } catch (err) {
    refusedCount = /vector count|refusing/i.test(String(err?.message));
  }
  add('SEM-15', 'embedding contract', true, refusedCount,
    'an embedder returning the wrong vector count is refused');
  let doubleCalls = 0;
  const trackingDouble = neuralEmbedder(async (texts) => {
    doubleCalls += texts.length;
    return texts.map(() => {
      const v = new Float64Array(1536);
      v[0] = 1;
      return v;
    });
  }, { id: 'tracking-double', dimensions: 1536 });
  const neuralIndex = await buildSemanticIndex(evidenceIndex(), rules, sources, { embedder: trackingDouble });
  await semanticSearch(neuralIndex, 'lost passport', { topK: 3 });
  add('SEM-16', 'embedding contract', true, doubleCalls > evidenceIndex().length,
    `queries go through the SAME embedder that built the documents (${doubleCalls} embeddings: documents + query)`);
  return { system: 'v2.5-semantic-fallback', dev: m.dev, test: m.test };
}
