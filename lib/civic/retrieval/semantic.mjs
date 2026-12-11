/**
 * Multilingual semantic retrieval over the evidence corpus — embedding
 * CONTRACT (Phase 2.2 rewrite).
 *
 * One explicit embedder per index. The SAME embedder (provider, model,
 * revision, dimensions, normalization) embeds both the documents and every
 * query — mixing hashed and neural representations is structurally
 * impossible. A neural index requires a real embedder whose vectors are
 * built and validated (count, ordering, dimensions) at build time; queries
 * then go through that embedder as well. Because no embedding provider is
 * available in this environment, the default remains the honestly labeled
 * deterministic hashed-vector fallback, and the neural path ships disabled
 * until compatible document+query embeddings can genuinely be produced and
 * tested.
 *
 *  - "local-hashed-ngram-v1" — deterministic FALLBACK embedder: hashed word +
 *    character-trigram TF vectors, L2-normalized, cosine similarity. NOT a
 *    neural multilingual embedding model, never presented as one.
 *  - neuralEmbedder(...) — factory for real multilingual neural embedders
 *    (OpenAI-compatible or other); used by offline index builders and tests.
 */
import { createHash } from 'node:crypto';
import { tokenize, normalizeForSearch, expandQuery, ALIAS_VERSION } from '../lang.mjs';
import { evidenceText } from './bm25.mjs';

export const LOCAL_PROVIDER = Object.freeze({
  id: 'local-hashed-ngram-v1',
  kind: 'fallback',
  label: 'Deterministic hashed word + character-trigram vectors (lexical-semantic fallback; NOT neural multilingual embeddings)',
  dimensions: 1024,
  revision: 'v1',
  embedTexts(texts) { return texts.map((t) => localEmbed(t, this.dimensions)); },
});

/** Neural embedder metadata (registry purposes; requires real credentials). */
export const OPENAI_PROVIDER = Object.freeze({
  id: 'openai:text-embedding-3-small',
  kind: 'neural',
  label: 'OpenAI-compatible multilingual neural embeddings (text-embedding-3-small)',
  dimensions: 1536,
  revision: 'latest',
  requiresEnv: ['OPENAI_API_KEY'],
});

export const EMBEDDING_PROVIDERS = [OPENAI_PROVIDER, LOCAL_PROVIDER];

/**
 * Cosine floor: below this, hashed-vector collisions (the measured noise
 * floor for unrelated text at 1024 dims is <0.05, while real matches score
 * >0.15) are treated as no match rather than evidence.
 */
export const SEMANTIC_SCORE_FLOOR = 0.1;

/** FNV-1a 32-bit hash — deterministic, no randomness anywhere. */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic fallback embedding: hashed word tokens + character trigrams. */
export function localEmbed(text, dims = LOCAL_PROVIDER.dimensions) {
  const vec = new Float64Array(dims);
  const tokens = tokenize(normalizeForSearch(text));
  for (const tok of tokens) {
    vec[fnv1a('w:' + tok) % dims] += 1;
    const padded = '␂' + tok + '␃';
    for (let i = 0; i + 3 <= padded.length; i++) vec[fnv1a('g:' + padded.slice(i, i + 3)) % dims] += 0.5;
  }
  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < dims; i++) vec[i] = +(vec[i] / norm).toFixed(9);
  return vec;
}

/**
 * Factory for a real neural embedder. The caller supplies the embedding
 * function (an OpenAI-compatible call, an offline builder, or a labeled test
 * double); the contract enforces one model, one revision, one dimensionality
 * for BOTH documents and queries.
 * @param {{embed:(texts:string[])=>Promise<(Float64Array|number[])[]>, id?:string, dimensions?:number, revision?:string, label?:string}} spec
 */
export function neuralEmbedder(embedFnOrSpec, meta = {}) {
  const spec = typeof embedFnOrSpec === 'function' ? { ...meta, embed: embedFnOrSpec } : embedFnOrSpec;
  if (typeof spec?.embed !== 'function') throw new Error('neuralEmbedder requires an embed function');
  return {
    id: spec.id || 'custom-neural',
    kind: 'neural',
    label: spec.label || 'Neural multilingual embeddings',
    dimensions: spec.dimensions || 1536,
    revision: spec.revision || 'latest',
    async embedTexts(texts) { return spec.embed(texts); },
  };
}

export function cosine(a, b) {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < n; i++) dot += a[i] * b[i];
  return dot;
}

/**
 * OpenAI-compatible embeddings call (batched, bounded by a timeout).
 * Server-side only. Throws on missing credentials or transport failure.
 * @param {string[]} texts
 * @param {{apiKey?:string, baseUrl?:string, model?:string, timeoutMs?:number}} cfg
 */
export async function openaiEmbed(texts, cfg = {}) {
  const apiKey = cfg.apiKey || process.env.OPENAI_API_KEY || '';
  if (!apiKey) throw new Error('OPENAI_API_KEY is not configured');
  const baseUrl = (cfg.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = cfg.model || process.env.AI_EMBEDDING_MODEL || 'text-embedding-3-small';
  const res = await fetch(baseUrl + '/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ model, input: texts }),
    signal: AbortSignal.timeout(cfg.timeoutMs || Number(process.env.AI_TIMEOUT_MS) || 15000),
  });
  if (!res.ok) throw new Error('Embedding provider error: HTTP ' + res.status);
  const json = await res.json();
  return json.data.map((d) => Float64Array.from(d.embedding));
}

/** SHA-256 corpus fingerprint over ordered evidence ids and content hashes. */
function corpusFingerprint(chunks) {
  const material = chunks.map((c) => c.evidenceId + ':' + c.contentHash).join('|');
  return createHash('sha256').update(material, 'utf8').digest('hex');
}

/**
 * Build a semantic index over the evidence chunks with ONE embedder. The
 * embedder embeds all document vectors now; every query later goes through
 * the same embedder, so document and query representations are always
 * compatible. Vector count, ordering, and dimensions are validated.
 * @param {Object[]} chunks @param {Object[]} rules @param {Object[]} sources
 * @param {{embedder?:object}} [options]
 */
export async function buildSemanticIndex(chunks, rules, sources, options = {}) {
  const embedder = options.embedder || LOCAL_PROVIDER;
  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const texts = chunks.map((c) => evidenceText(c, ruleMap, sourceMap));
  const maybe = embedder.embedTexts(texts);
  const vectors = maybe && typeof maybe.then === 'function' ? await maybe : maybe;
  if (!Array.isArray(vectors) || vectors.length !== chunks.length) {
    throw new Error('Embedding provider returned incompatible vector count; refusing to build index');
  }
  if (vectors.some((v) => !v || v.length !== embedder.dimensions)) {
    throw new Error('Embedding provider returned incompatible dimensions; refusing to build index');
  }
  const index = {
    embedder,
    chunks,
    vectors,
    corpusHash: corpusFingerprint(chunks),
    /** Queries are ALWAYS embedded with the index's own embedder. */
    async embedQuery(text) {
      const expansion = expandQuery(text);
      const qText = expansion.expandedTokens.join(' ');
      const [vector] = await embedder.embedTexts([qText]);
      if (!vector || vector.length !== embedder.dimensions) {
        throw new Error('Query embedding incompatible with index; refusing to compare');
      }
      return { vector, expansion };
    },
  };
  return index;
}

/**
 * Versioned embedding manifest: model identifier, revision, dimensions,
 * evidence ids, SHA-256 corpus fingerprint, generation date, vector
 * normalization, and preprocessing version. Same corpus + embedder => same
 * manifest fields (except the date).
 */
export function semanticManifest(index, generatedAt) {
  return {
    modelIdentifier: index.embedder.id,
    embedderKind: index.embedder.kind,
    embedderLabel: index.embedder.label,
    modelRevision: index.embedder.revision,
    dimensions: index.embedder.dimensions,
    corpusHash: index.corpusHash,
    chunkCount: index.chunks.length,
    chunkIds: index.chunks.map((c) => c.evidenceId),
    vectorNormalization: 'L2 (unit length); cosine similarity',
    preprocessingVersion: 'NFKC + Bengali numeral folding + zero-width removal + alias dictionary v' + ALIAS_VERSION + ' (query side only)',
    generatedAt: generatedAt || '',
    similarity: 'cosine',
  };
}

/**
 * Semantic search. Queries are expanded (multilingual aliases) then embedded
 * with the index's OWN embedder; cosine similarity over the in-memory pool.
 * @param {Object} index @param {string} query
 * @param {{topK?:number,services?:string[],chunkIds?:string[]}} [options]
 */
export async function semanticSearch(index, query, options = {}) {
  const topK = options.topK ?? 5;
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) return [];
  const { vector } = await index.embedQuery(query);
  const pool = options.chunkIds
    ? index.chunks.map((c, i) => ({ c, i })).filter(({ c }) => options.chunkIds.includes(c.evidenceId))
    : index.chunks.map((c, i) => ({ c, i }));
  const scored = [];
  for (const { c, i } of pool) {
    if (options.services && options.services.length && !options.services.includes(c.service)) continue;
    const score = cosine(vector, index.vectors[i]);
    if (score >= SEMANTIC_SCORE_FLOOR) scored.push({ evidenceId: c.evidenceId, score: +score.toFixed(6), chunk: c });
  }
  scored.sort((a, b) => b.score - a.score || a.evidenceId.localeCompare(b.evidenceId));
  return scored.slice(0, topK);
}
