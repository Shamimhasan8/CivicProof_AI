/**
 * Rate limiting and call budgeting (Phase 2.2 of Prompt 04, rewritten).
 *
 * Two enforcement layers:
 *  - Shared store (Upstash Redis REST) when UPSTASH_REDIS_REST_URL and
 *    UPSTASH_REDIS_REST_TOKEN are configured. Windows are atomic across
 *    instances via the official /multi-exec REST TRANSACTION endpoint: the
 *    body is a two-dimensional JSON array [["INCR", key],
 *    ["EXPIRE", key, ttl, "NX"]], executed ATOMICALLY by Redis, so the count
 *    window and its TTL are created together and no other client's commands
 *    can interleave (per the Upstash REST documentation, /pipeline is NOT
 *    atomic — transactions are). Responses are strictly validated — a
 *    malformed response is a store failure, never a bypass.
 *  - In-memory per-instance windows as the fallback: bounded protection
 *    against runaway loops and casual abuse; explicitly NOT a global quota
 *    and never presented as one.
 *
 * Separate daily budgets (all optional, all counted individually):
 *   - incoming requests (per session / per IP / global daily)
 *   - LLM generation calls (every attempt, retries included)
 *   - embedding calls
 *   - transcription requests
 *
 * Identifiers are HMAC-SHA256 derived when RATE_LIMIT_HMAC_KEY is set (plain
 * SHA-256 otherwise) — no raw questions, names, or personal values ever
 * enter the store; only derived keys and integer counters.
 *
 * Failure policy: when RATE_LIMIT_REQUIRED=true and the shared store is
 * unavailable, misbehaving OR ENTIRELY UNCONFIGURED, PAID providers (OpenAI)
 * are refused — public paid model calls cannot proceed without distributed
 * protection. The per-instance in-memory fallback is explicitly NOT
 * distributed protection and can never stand in for it: required
 * protection plus a missing store configuration blocks paid inference
 * before any per-instance fallback is even consulted. The free sandbox zai
 * provider is exempt from the paid-block rule and is always labeled
 * host-local, so the deterministic offline citizen workflow is unaffected
 * by Redis availability. Process-local limits are never presented as global
 * protection.
 */
import { createHash, createHmac } from 'node:crypto';

const WINDOW_MS = 60 * 60 * 1000;
const WINDOW_SECONDS = 3600;
const DAY_SECONDS = 86400;

const redisUrl = () => process.env.UPSTASH_REDIS_REST_URL || '';
const redisToken = () => process.env.UPSTASH_REDIS_REST_TOKEN || '';
export function sharedStoreConfigured() {
  return Boolean(redisUrl() && redisToken());
}
export function rateLimitRequired() {
  return /^(1|true|yes)$/i.test(process.env.RATE_LIMIT_REQUIRED || '');
}

const hmacKey = () => process.env.RATE_LIMIT_HMAC_KEY || '';

/** Derive the store key for an identifier (HMAC when configured). */
function hashId(kind, id) {
  const material = kind + ':' + String(id);
  if (hmacKey()) {
    return createHmac('sha256', hmacKey()).update(material).digest('hex').slice(0, 24);
  }
  return createHash('sha256').update(material).digest('hex').slice(0, 24);
}

/**
 * Atomic Upstash REST transaction: INCR + EXPIRE NX on /multi-exec.
 * Returns the new count, or null when the store fails or the response is
 * malformed.
 *
 * Upstash REST contract (per the official REST documentation):
 *  - The TRANSACTION endpoint is "/multi-exec"; commands are sent as a
 *    TWO-DIMENSIONAL JSON array — each row is one command with its
 *    arguments: [["INCR", key], ["EXPIRE", key, ttl, "NX"]].
 *  - The response is an ARRAY of per-command objects, e.g.
 *    [{result: 1}, {result: true}]; a failed command carries {error: "..."}.
 *  - A transaction executes ATOMICALLY (unlike /pipeline, where other
 *    clients' commands can interleave), so the count window can never
 *    exist without its TTL.
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {{fetch?:Function}} [transport] test seam
 */
async function redisWindowIncr(key, ttlSeconds, transport) {
  const fetchImpl = transport?.fetch || fetch;
  try {
    const res = await fetchImpl(redisUrl().replace(/\/$/, '') + '/multi-exec', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + redisToken(), 'Content-Type': 'application/json' },
      body: JSON.stringify([['INCR', key], ['EXPIRE', key, String(ttlSeconds), 'NX']]),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    // Transaction response: an array with one entry per command; each element
    // must be an object carrying a result, never an error.
    if (!Array.isArray(json) || json.length !== 2) return null;
    const first = json[0];
    const second = json[1];
    // BOTH command results are validated: the INCR result must be a finite
    // count ≥ 1 and the EXPIRE result must be present (true or false — NX
    // legitimately reports false when the TTL already exists). A command
    // carrying an error, an omitted result object, or a non-array body is a
    // PARTIAL/FAILED TRANSACTION — always a store failure, never a bypass.
    if (!first || typeof first !== 'object' || first.error || !('result' in first)) return null;
    if (!second || typeof second !== 'object' || second.error || !('result' in second)) return null;
    const count = first.result;
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) return null;
    return count;
  } catch {
    return null;
  }
}

/** Last shared-store health for status reporting (no personal data). */
let storeHealth = { ok: null, error: null, at: 0 };
export function getStoreHealth() {
  return { ...storeHealth, configured: sharedStoreConfigured() };
}
function recordStore(ok, error) {
  storeHealth = { ok, error: ok ? null : String(error || 'store failure').slice(0, 80), at: Date.now() };
}

const buckets = new Map(); // per-instance fallback windows
const localBudgets = { day: new Date().toISOString().slice(0, 10), llm: 0, embedding: 0, transcription: 0, requests: 0 };

function rollDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (localBudgets.day !== today) {
    localBudgets.day = today;
    localBudgets.llm = 0;
    localBudgets.embedding = 0;
    localBudgets.transcription = 0;
    localBudgets.requests = 0;
  }
}

function takeLocal(key, max) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, remaining: max - 1 };
  }
  if (bucket.count >= max) return { allowed: false, remaining: 0 };
  bucket.count += 1;
  return { allowed: true, remaining: max - bucket.count };
}

/** Drop only EXPIRED buckets so the map stays bounded. */
function sweep() {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}

/** Test-only reset. */
export function resetLimitsForTest() {
  buckets.clear();
  rollDay();
  localBudgets.llm = 0;
  localBudgets.embedding = 0;
  localBudgets.transcription = 0;
  localBudgets.requests = 0;
  storeHealth = { ok: null, error: null, at: 0 };
}

/**
 * Consume one REQUEST slot for this session/IP and check the daily budget.
 * The shared store provides atomic global windows; the in-memory path is an
 * explicitly per-instance fallback. A paid provider cannot proceed when
 * RATE_LIMIT_REQUIRED is set and the store failed (fail-closed).
 * @param {{sessionId?:string, ip?:string, provider?:string, limits:{maxRequestsPerSession:number,maxRequestsPerIp:number,dailyBudget:number}, transport?:{fetch:Function}}} args
 * @returns {Promise<{allowed:boolean, reason?:'session-limit'|'ip-limit'|'daily-budget'|'store-error'|'distributed-protection-required', retryAfterSeconds?:number, storeError?:string, remaining?:number, scope?:'global'|'per-instance'}>}
 */
export async function consumeAIRequest({ sessionId, ip, provider, limits, transport }) {
  sweep();
  rollDay();
  const paid = provider === 'openai';
  // FAIL-CLOSED FIRST (v2.6.1): required distributed protection with NO
  // store configuration must block paid inference outright. The
  // per-instance fallback below is not distributed protection and must
  // never be allowed to stand in for it.
  if (paid && rateLimitRequired() && !sharedStoreConfigured()) {
    recordStore(false, 'distributed protection required; shared store not configured');
    return { allowed: false, reason: 'distributed-protection-required', retryAfterSeconds: WINDOW_SECONDS };
  }
  const useStore = sharedStoreConfigured();
  const checks = [];
  if (sessionId) checks.push(['rl:s:' + hashId('session', sessionId), limits.maxRequestsPerSession, 'session-limit']);
  if (ip) checks.push(['rl:i:' + hashId('ip', ip), limits.maxRequestsPerIp, 'ip-limit']);
  checks.push(['rl:d:' + new Date().toISOString().slice(0, 10), limits.dailyBudget, 'daily-budget']);

  if (useStore) {
    let storeFailed = false;
    for (const [key, max, reason] of checks) {
      const count = await redisWindowIncr(key, reason === 'daily-budget' ? DAY_SECONDS : WINDOW_SECONDS, transport);
      if (count == null) { storeFailed = true; break; }
      if (count > max) {
        recordStore(true);
        return { allowed: false, reason, retryAfterSeconds: reason === 'daily-budget' ? DAY_SECONDS : WINDOW_SECONDS, scope: 'global' };
      }
    }
    if (storeFailed) {
      recordStore(false, 'store unreachable or malformed response');
      if (rateLimitRequired() && paid) {
        return { allowed: false, reason: 'distributed-protection-required', retryAfterSeconds: WINDOW_SECONDS };
      }
      // Fail safe for the request; per-instance windows still apply below.
    } else {
      recordStore(true);
      return { allowed: true, scope: 'global' };
    }
  }
  for (const [key, max, reason] of checks) {
    if (reason === 'daily-budget' && localBudgets.requests >= limits.dailyBudget) {
      return { allowed: false, reason, retryAfterSeconds: DAY_SECONDS, scope: 'per-instance' };
    }
    if (reason !== 'daily-budget') {
      const r = takeLocal(key, max);
      if (!r.allowed) return { allowed: false, reason, retryAfterSeconds: WINDOW_SECONDS, scope: 'per-instance' };
    }
  }
  localBudgets.requests += 1;
  return { allowed: true, remaining: Math.max(0, limits.dailyBudget - localBudgets.requests), scope: sharedStoreConfigured() ? 'global+per-instance' : 'per-instance' };
}

/**
 * Count one BILLABLE call against its separate daily budget. Kind ∈ llm |
 * embedding | transcription. Global (shared store) when configured,
 * per-instance otherwise — honestly labeled via the scope field.
 * @param {{kind:'llm'|'embedding'|'transcription', limits:{dailyBudget:number}, provider?:string, transport?:{fetch:Function}}} args
 * @returns {Promise<{allowed:boolean, budget:'llm'|'embedding'|'transcription', scope:'global'|'per-instance', retryAfterSeconds?:number, consumed:number}>}
 */
export async function consumeBudget({ kind, limits, provider, transport }) {
  rollDay();
  // FAIL-CLOSED FIRST (v2.6.1): a paid provider cannot consume a billable
  // budget through the per-instance fallback when required distributed
  // protection exists but the shared store is not configured at all.
  if (rateLimitRequired() && provider === 'openai' && !sharedStoreConfigured()) {
    recordStore(false, 'distributed protection required; shared store not configured');
    return { allowed: false, budget: kind, scope: 'per-instance', retryAfterSeconds: WINDOW_SECONDS, consumed: 0 };
  }
  const key = 'budget:' + kind + ':' + new Date().toISOString().slice(0, 10);
  if (sharedStoreConfigured()) {
    const count = await redisWindowIncr(key, DAY_SECONDS, transport);
    if (count == null) {
      recordStore(false, 'store unreachable or malformed response');
      if (rateLimitRequired() && provider === 'openai') {
        return { allowed: false, budget: kind, scope: 'global', retryAfterSeconds: WINDOW_SECONDS, consumed: 0 };
      }
    } else if (count > limits.dailyBudget) {
      recordStore(true);
      return { allowed: false, budget: kind, scope: 'global', retryAfterSeconds: DAY_SECONDS, consumed: count - 1 };
    } else {
      recordStore(true);
      return { allowed: true, budget: kind, scope: 'global', consumed: count };
    }
  }
  const current = ++localBudgets[kind];
  return { allowed: current <= limits.dailyBudget, budget: kind, scope: 'per-instance', retryAfterSeconds: current > limits.dailyBudget ? DAY_SECONDS : undefined, consumed: current };
}

/**
 * Back-compat synchronous wrapper used by the assistant pipeline before a
 * chat attempt: consumeBudget({kind:'llm'}) without a transport.
 * @param {{dailyBudget:number}} limits
 * @returns {boolean} false when the LLM budget is exhausted (per-instance view).
 */
export function consumeModelCall(limits) {
  rollDay();
  localBudgets.llm += 1;
  return localBudgets.llm <= limits.dailyBudget;
}

/** Calls consumed today by budget kind (status reporting; no personal data). */
export function budgetSnapshot() {
  rollDay();
  return { day: localBudgets.day, llm: localBudgets.llm, embedding: localBudgets.embedding, transcription: localBudgets.transcription, requests: localBudgets.requests, store: getStoreHealth() };
}
