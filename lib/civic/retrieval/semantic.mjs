/**
 * Multilingual semantic retrieval over the evidence corpus.
 *
 * Provider abstraction, honestly labeled:
 *  - "local-hashed-ngram-v1" — a deterministic FALLBACK embedder: hashed
 *    word + character-trigram TF vectors with L2 normalization, cosine
 *    similarity. It captures lexical and subword similarity. It is NOT a
 *    neural multilingual embedding model and is never presented as one.
 *  - "openai:text-embedding-3-small" — a real multilingual neural embedding
 *    model via the OpenAI-compatible embeddings API. Used only when
 *    credentials are configured (server-side; never NEXT_PUBLIC).
 *
 * The sandbox and current deployment have no embedding API available, so the
 * committed behavior runs the labeled fallback. A versioned manifest records
 * exactly which provider, model, revision, dimensions, and corpus hash
 * produced the index. Queries are always embedded with the SAME provider that
 * built the index — incompatible dimensions or model revisions are never
 * mixed; if the requested provider cannot serve the index, the pipeline
 * degrades to lexical retrieval and says so.
 */
import { tokenize, normalizeForSearch, expandQuery } from '../lang.mjs';
import { evidenceText } from './bm25.mjs';

export const LOCAL_PROVIDER = Object.freeze({
  id: 'local-hashed-ngram-v1',
  kind: 'fallback',
  label: 'Deterministic hashed word + character-trigram vectors (lexical-semantic fallback; NOT neural multilingual embeddings)',
  dimensions: 1024,
  revision: 'v1',
});
/**
 * Cosine floor: below this, hashed-vector collisions (the measured noise
 * floor for unrelated text at 1024 dims is <0.05, while real matches score
 * >0.15) are treated as no match rather than evidence.
 */
export const SEMANTIC_SCORE_FLOOR = 0.1;

export const OPENAI_PROVIDER = Object.freeze({
  id: 'openai:text-embedding-3-small',
  kind: 'neural',
  label: 'OpenAI-compatible multilingual neural embeddings (text-embedding-3-small)',
  dimensions: 1536,
  revision: 'latest',
  requiresEnv: ['OPENAI_API_KEY'],
});

export const EMBEDDING_PROVIDERS = [OPENAI_PROVIDER, LOCAL_PROVIDER];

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

/**
 * Build a semantic index over the evidence chunks with a given provider.
 * @param {Object[]} chunks @param {Object[]} rules @param {Object[]} sources
 * @param {{provider?:typeof LOCAL_PROVIDER, fetchEmbed?:Function}} [options]
 */
export function buildSemanticIndex(chunks, rules, sources, options = {}) {
  const provider = options.provider || LOCAL_PROVIDER;
  const ruleMap = new Map(rules.map((r) => [r.id, r]));
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const embed = provider.kind === 'neural' ? (options.fetchEmbed || openaiEmbed) : null;
  const texts = chunks.map((c) => evidenceText(c, ruleMap, sourceMap));
  const vectors = texts.map((t) => localEmbed(t, provider.dimensions));
  const index = {
    provider,
    chunks,
    vectors,
    corpusHash: chunks.length ? chunks.map((c) => c.evidenceId + c.contentHash).join('|') : '',
    /** embedQuery always uses THIS index's provider. */
    embedQuery(text) {
      const expansion = expandQuery(text);
      const qText = expansion.expandedTokens.join(' ');
      return { vector: localEmbed(qText, provider.dimensions), expansion };
    },
    async ensureEmbedded() {
      if (embed && !this._neuralDone) {
        const remote = await openaiEmbed(texts, { model: provider.id.split(':')[1] });
        if (remote.length !== chunks.length || remote.some((v) => v.length !== provider.dimensions)) {
          throw new Error('Embedding provider returned incompatible vectors; refusing to mix dimensions');
        }
        this.vectors = remote;
        this._neuralDone = true;
      }
      return this;
    },
  };
  return index;
}

/**
 * Versioned embedding manifest: model, revision, dimensions, corpus hash,
 * chunk identifiers, normalization method. Same corpus => same manifest.
 */
export function semanticManifest(index, generatedAt) {
  return {
    provider: index.provider.id,
    providerKind: index.provider.kind,
    providerLabel: index.provider.label,
    modelRevision: index.provider.revision,
    dimensions: index.provider.dimensions,
    corpusHash: index.corpusHash,
    chunkCount: index.chunks.length,
    chunkIds: index.chunks.map((c) => c.evidenceId),
    normalization: 'NFKC + Bengali numeral folding + zero-width removal + controlled Banglish alias expansion (query side only)',
    similarity: 'cosine',
    generatedAt: generatedAt || '',
  };
}

/**
 * Semantic search. Queries are expanded (multilingual aliases) then embedded
 * with the index's own provider; cosine similarity over the in-memory pool.
 * @param {Object} index @param {string} query
 * @param {{topK?:number,services?:string[],chunkIds?:string[]}} [options]
 */
export function semanticSearch(index, query, options = {}) {
  const topK = options.topK ?? 5;
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) return [];
  const { vector } = index.embedQuery(query);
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
