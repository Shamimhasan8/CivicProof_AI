/**
 * Hybrid evidence retrieval: lexical (BM25) + semantic candidates fused with
 * Reciprocal Rank Fusion, then scope/conflict checks, deterministic
 * reranking, and optional MMR diversity selection.
 *
 *   RRF(d) = Σ_i 1 / (k + rank_i(d))     (k = 60 by default)
 *   MMR(d) = λ · relevance(d,q) − (1−λ) · max_similarity(d, selected)
 *
 * BM25 scores and cosine similarities are NEVER combined directly (their
 * scales are not calibrated); only ranks enter RRF. Every stage is recorded
 * in the result metadata so the pipeline is auditable.
 *
 * Pipeline: 1 validate → 2 redact → 3 language+intent → 4 controlled
 * expansion (inside the retrievers) → 5 service/jurisdiction filter →
 * 6 BM25 candidates → 7 semantic candidates → 8 RRF fusion → 9 scope and
 * conflict checks → 10 deterministic rerank → 11 select (+ optional MMR).
 */
import { buildBM25Index, bm25Search, evidenceText } from './bm25.mjs';
import { buildSemanticIndex, semanticSearch, localEmbed, cosine, LOCAL_PROVIDER } from './semantic.mjs';
import { detectIntent, INTENT_RULES } from '../intent.mjs';
import { redactForInference } from '../privacy.mjs';

export const HYBRID_DEFAULTS = Object.freeze({ rrfK: 60, candidateK: 10, topK: 4, mmrLambda: 0.7 });

/**
 * @param {Object[]} chunks @param {Object[]} rules @param {Object[]} sources
 */
export async function buildHybridIndex(chunks, rules, sources) {
  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  return {
    bm25: buildBM25Index(chunks, rules, sources),
    semantic: await buildSemanticIndex(chunks, rules, sources),
    diversity: chunks.map((c) => localEmbed(evidenceText(c, ruleMap, sourceMap), LOCAL_PROVIDER.dimensions)),
    chunks,
    rules,
    sources,
    sourceMap,
  };
}

/**
 * @param {Object} index from buildHybridIndex
 * @param {string} query raw citizen query
 * @param {{topK?:number, rrfK?:number, rerank?:boolean, mmr?:boolean, mmrLambda?:number, services?:string[]}} [options]
 */
export async function hybridRetrieve(index, query, options = {}) {
  const cfg = { ...HYBRID_DEFAULTS, ...options };
  const stages = [];
  // 1 — validate
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) {
    return { results: [], stage: 'validation', meta: { note: 'Query rejected by validation' } };
  }
  // 2 — redact sensitive information before anything leaves the pipeline
  const { redacted, counts, total } = redactForInference(query);
  stages.push('redaction: ' + total + ' item(s)');
  // 3 — language and intent
  const intent = detectIntent(redacted);
  stages.push('intent: ' + (intent.intents.map((i) => i.intent).join('+') || 'general'));
  // 5 — service scope (explicit options win; otherwise intent-derived scope)
  const services = options.services && options.services.length ? options.services : intent.services.length ? intent.services : null;
  // 6 + 7 — candidates (4: controlled alias expansion happens inside)
  const bm25Hits = bm25Search(index.bm25, redacted, { topK: cfg.candidateK, services });
  const semanticHits = await semanticSearch(index.semantic, redacted, { topK: cfg.candidateK, services });
  // 8 — reciprocal rank fusion over ranks only
  const rrf = new Map();
  const ranks = { bm25: {}, semantic: {} };
  bm25Hits.forEach((h, i) => { ranks.bm25[h.evidenceId] = i + 1; });
  semanticHits.forEach((h, i) => { ranks.semantic[h.evidenceId] = i + 1; });
  for (const id of new Set([...Object.keys(ranks.bm25), ...Object.keys(ranks.semantic)])) {
    let score = 0;
    if (ranks.bm25[id]) score += 1 / (cfg.rrfK + ranks.bm25[id]);
    if (ranks.semantic[id]) score += 1 / (cfg.rrfK + ranks.semantic[id]);
    rrf.set(id, score);
  }
  // 9 — scope and conflict checks: drop conflicting/superseded chunks, dedupe
  const chunkById = new Map(index.chunks.map((c) => [c.evidenceId, c]));
  const fused = [...rrf.entries()]
    .map(([id, rrfScore]) => ({ evidenceId: id, rrfScore: +rrfScore.toFixed(8), chunk: chunkById.get(id) }))
    .filter((e) => e.chunk && !['CONFLICTING', 'SUPERSEDED'].includes(e.chunk.reviewStatus));
  // 10 — deterministic rerank: RRF + intent alignment (per-intent override for
  // compound queries), service scope, retrieval reliability, review status.
  const intentRules = new Set(options.boostRules || intent.matchedRules);
  const rerankScore = (e) => {
    let s = e.rrfScore;
    if (intentRules.size && e.chunk.ruleIds.some((r) => intentRules.has(r))) s += 0.0040;
    if (services && services.includes(e.chunk.service) && !services.includes('passport_reissue')) s += 0.0010;
    const source = index.sourceMap.get(e.chunk.sourceId);
    if (source?.accessStatus === 'DIRECTLY_RETRIEVED') s += 0.0005;
    if (e.chunk.reviewStatus === 'REVIEWED') s += 0.0005;
    return +s.toFixed(8);
  };
  let ranked = fused.map((e) => ({ ...e, rerankScore: cfg.rerank === false ? e.rrfScore : rerankScore(e) }));
  ranked.sort((a, b) => b.rerankScore - a.rerankScore || a.evidenceId.localeCompare(b.evidenceId));
  // 11 — select; optional MMR for evidence diversity
  let selected = ranked.slice(0, cfg.topK);
  if (cfg.mmr) {
    const pool = ranked;
    const chosen = [];
    const maxRr = pool.length ? pool[0].rerankScore : 1;
    while (chosen.length < cfg.topK && chosen.length < pool.length) {
      let best = null;
      let bestScore = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        if (chosen.includes(pool[i])) continue;
        const rel = maxRr > 0 ? pool[i].rerankScore / maxRr : 0;
        let maxSim = 0;
        const vi = index.chunks.findIndex((c) => c.evidenceId === pool[i].evidenceId);
        for (const c of chosen) {
          const vj = index.chunks.findIndex((c2) => c2.evidenceId === c.evidenceId);
          maxSim = Math.max(maxSim, cosine(index.diversity[vi], index.diversity[vj]));
        }
        const mmrScore = cfg.mmrLambda * rel - (1 - cfg.mmrLambda) * maxSim;
        if (mmrScore > bestScore + 1e-12 || (Math.abs(mmrScore - bestScore) <= 1e-12 && (!best || pool[i].evidenceId < best.evidenceId))) {
          bestScore = mmrScore; best = pool[i];
        }
      }
      chosen.push(best);
    }
    selected = chosen;
  }
  stages.push('fused ' + fused.length + ' candidates from ' + bm25Hits.length + ' bm25 + ' + semanticHits.length + ' semantic');
  return {
    results: selected.map((e) => ({
      evidenceId: e.evidenceId,
      rrfScore: e.rrfScore,
      rerankScore: e.rerankScore,
      bm25Rank: ranks.bm25[e.evidenceId] || null,
      semanticRank: ranks.semantic[e.evidenceId] || null,
      chunk: e.chunk,
    })),
    meta: {
      stage: 'selected',
      language: intent.language,
      intents: intent.intents,
      compound: intent.compound,
      redactionCounts: counts,
      services: services || ['passport_reissue'],
      stages,
      provider: index.semantic.embedder.id,
    },
  };
}

/**
 * Compound-query handling: when a query contains several intents, retrieve
 * per intent (intent-scoped service filters and rule boosts) and return
 * grouped evidence for each; a single-intent query returns one group.
 * @param {Object} index @param {string} query
 * @param {{topK?:number}} [options]
 */
export async function retrieveCompound(index, query, options = {}) {
  const topK = options.topK ?? 4;
  const probe = await hybridRetrieve(index, query, { topK: Math.max(topK, 10) });
  if (probe.stage === 'validation' || !probe.meta?.intents) {
    return { compound: false, groups: [{ intent: 'general', results: [] }], meta: probe.meta || { note: 'Query rejected' } };
  }
  if (!probe.meta.compound) {
    const primary = probe.meta.intents[0]?.intent || 'general';
    return { compound: false, groups: [{ intent: primary, results: probe.results.slice(0, topK) }], meta: probe.meta };
  }
  const groups = [];
  for (const i of probe.meta.intents) {
    const rule = INTENT_RULES.find((r) => r.intent === i.intent);
    const scoped = await hybridRetrieve(index, query, { topK, services: rule?.services, boostRules: rule?.rules });
    groups.push({ intent: i.intent, results: scoped.results });
  }
  return { compound: true, groups, meta: probe.meta };
}
