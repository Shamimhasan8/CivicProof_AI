/**
 * BM25 lexical retrieval over the canonical evidence corpus.
 *
 *   score(q,d) = Σ IDF(t) × [tf(t,d) × (k1 + 1)] / [tf(t,d) + k1 × (1 − b + b × |d| / avgdl)]
 *
 * IDF uses the non-negative Lucene form: IDF(t) = ln(1 + (N − df + 0.5)/(df + 0.5)).
 * Defaults k1 = 1.2, b = 0.75; parameters were tuned ONLY on the development
 * split (tests/fixtures/retrieval-dev.json), never on the test split.
 *
 * Documents are the clause-level evidence chunks. The indexed text is the
 * original passage plus the linked rule's title/Bengali title/search terms and
 * the source title — derived metadata only, never invented content. Queries
 * pass through the multilingual normalization and controlled Banglish alias
 * expansion (lib/civic/lang.mjs); the original query tokens are always kept.
 *
 * Ranking is deterministic: score descending, then stable evidence ID.
 */
import { tokenize, normalizeForSearch, expandQuery } from '../lang.mjs';

export const BM25_DEFAULTS = Object.freeze({ k1: 1.2, b: 0.75 });

/**
 * @typedef {Object} BM25Index
 * @property {number} docCount
 * @property {number} avgdl
 * @property {{chunk: Object, length:number, tf:Map<string,number>}} docs
 * @property {Map<string,number>} df
 * @property {{k1:number,b:number}} params
 * @property {string} corpusHash
 */

/**
 * The indexed text of an evidence chunk: the original passage plus the linked
 * rule's title/Bengali title/search terms and the source title. Derived
 * metadata only — never invented content. Shared by the lexical and semantic
 * retrievers so both index exactly the same document representation.
 */
export function evidenceText(chunk, ruleMap, sourceMap) {
  const parts = [chunk.originalPassage];
  for (const rid of chunk.ruleIds) {
    const r = ruleMap.get(rid);
    if (r) parts.push(r.title, r.bn, r.terms.join(' '));
  }
  const source = sourceMap.get(chunk.sourceId);
  if (source) parts.push(source.title);
  return parts.join(' ');
}

/**
 * @param {Object[]} chunks evidence records (clause-level)
 * @param {Object[]} rules rule mappings (for enriched index text)
 * @param {Object[]} sources registry sources
 * @param {{k1?:number,b?:number}} [params]
 * @returns {BM25Index}
 */
export function buildBM25Index(chunks, rules, sources, params = {}) {
  const merged = { ...BM25_DEFAULTS, ...params };
  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const docs = chunks.map((chunk) => {
    const tokens = tokenize(normalizeForSearch(evidenceText(chunk, ruleMap, sourceMap)));
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    return { chunk, length: tokens.length, tf };
  });
  const df = new Map();
  for (const doc of docs) for (const t of doc.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const totalLen = docs.reduce((s, d) => s + d.length, 0);
  return {
    docCount: docs.length,
    avgdl: docs.length ? totalLen / docs.length : 0,
    docs,
    df,
    params: merged,
    corpusHash: chunks.length ? chunks[0].corpusHash || '' : '',
  };
}

/**
 * BM25 search over the evidence corpus.
 * @param {BM25Index} index
 * @param {string} query raw citizen query (any script / Banglish)
 * @param {{topK?:number,services?:string[],chunkIds?:string[]}} [options] scope filters
 * @returns {{evidenceId:string,score:number,chunk:Object}[]}
 */
export function bm25Search(index, query, options = {}) {
  const topK = options.topK ?? 5;
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) return [];
  const expansion = expandQuery(query);
  const queryTokens = [...new Set(expansion.expandedTokens)];
  if (!queryTokens.length) return [];
  const { k1, b } = index.params;
  const pool = options.chunkIds
    ? index.docs.filter((d) => options.chunkIds.includes(d.chunk.evidenceId))
    : index.docs;
  const scored = [];
  for (const doc of pool) {
    if (options.services && options.services.length && !options.services.includes(doc.chunk.service)) continue;
    if (!doc.length) continue;
    let score = 0;
    for (const t of queryTokens) {
      const tf = doc.tf.get(t);
      if (!tf) continue;
      const df = index.df.get(t) || 0;
      const idf = Math.log(1 + (index.docCount - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.length) / index.avgdl)));
    }
    if (score > 0) scored.push({ evidenceId: doc.chunk.evidenceId, score: +score.toFixed(6), chunk: doc.chunk });
  }
  scored.sort((a, b2) => b2.score - a.score || a.evidenceId.localeCompare(b2.evidenceId));
  return scored.slice(0, topK);
}
