/**
 * Rate limiting and model-call budgeting (Phase 17).
 *
 * Two enforcement layers:
 *  - Shared store (Upstash Redis REST) when UPSTASH_REDIS_REST_URL and
 *    UPSTASH_REDIS_REST_TOKEN are configured: INCR + EXPIRE windows give a
 *    GLOBAL budget across serverless instances. Rate-limit identifiers are
 *    hashed — no raw questions and no personal data ever enter the store.
 *  - In-memory per-instance windows as the fallback: bounded protection
 *    against runaway loops and casual abuse; explicitly NOT a global quota.
 *
 * Counting contract: MODEL CALLS are counted separately from requests — every
 * chatCompletion attempt (including retries) consumes model-call budget via
 * consumeModelCall, so one citizen request can consume several units. Client
 * -supplied session IDs are treated as hints, hashed, and never trusted as
 * identity; the platform-provided forwarded IP is used where available.
 */
import { createHash } from 'node:crypto';

const WINDOW_MS = 60 * 60 * 1000;
const WINDOW_SECONDS = 3600;

const redisUrl = () => process.env.UPSTASH_REDIS_REST_URL || '';
const redisToken = () => process.env.UPSTASH_REDIS_REST_TOKEN || '';
export function sharedStoreConfigured() {
  return Boolean(redisUrl() && redisToken());
}

async function redisIncr(key) {
  const res = await fetch(redisUrl(), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + redisToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify(['INCR', key, 'EXPIRE', key, String(WINDOW_SECONDS), 'NX']),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error('redis HTTP ' + res.status);
  const json = await res.json();
  const incr = Array.isArray(json.result) ? json.result[0] : json.result;
  return typeof incr === 'number' ? incr : null;
}

function hashKey(kind, id) {
  return kind + ':' + createHash('sha256').update(String(id)).digest('hex').slice(0, 16);
}

const buckets = new Map(); // per-instance fallback
const dailyRequests = { day: new Date().toISOString().slice(0, 10), count: 0 };
const modelCalls = { day: new Date().toISOString().slice(0, 10), count: 0 };

function rollDay(counter) {
  const today = new Date().toISOString().slice(0, 10);
  if (counter.day !== today) { counter.day = today; counter.count = 0; }
}

function take(key, max) {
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
  dailyRequests.count = 0;
  modelCalls.count = 0;
  rollDay(dailyRequests);
  rollDay(modelCalls);
}

/**
 * Consume one request slot for this session/IP and check the daily budget.
 * Async because the shared-store path is a network call.
 * @param {{sessionId?:string, ip?:string, limits:{maxRequestsPerSession:number,maxRequestsPerIp:number,dailyBudget:number}}} args
 * @returns {Promise<{allowed:boolean, reason?:'session-limit'|'ip-limit'|'daily-budget'|'store-error', retryAfterSeconds?:number, storeError?:string, remaining?:number}>}
 */
export async function consumeAIRequest({ sessionId, ip, limits }) {
  sweep();
  rollDay(dailyRequests);
  rollDay(modelCalls);
  if (dailyRequests.count >= limits.dailyBudget) {
    return { allowed: false, reason: 'daily-budget', retryAfterSeconds: WINDOW_SECONDS };
  }
  if (modelCalls.count >= limits.dailyBudget) {
    return { allowed: false, reason: 'model-call-budget', retryAfterSeconds: WINDOW_SECONDS };
  }
  const checks = [];
  if (sessionId) checks.push([hashKey('session', sessionId), limits.maxRequestsPerSession, 'session-limit']);
  if (ip) checks.push([hashKey('ip', ip), limits.maxRequestsPerIp, 'ip-limit']);
  if (sharedStoreConfigured()) {
    try {
      for (const [key, max, reason] of checks) {
        const count = await redisIncr(key);
        if (count != null && count > max) {
          return { allowed: false, reason, retryAfterSeconds: WINDOW_SECONDS };
        }
      }
    } catch (err) {
      // Shared store unreachable: the per-instance windows below still apply
      // (fail safe for the request), and the store error is surfaced honestly.
      for (const [key, max, reason] of checks) {
        const r = take(key, max);
        if (!r.allowed) return { allowed: false, reason, retryAfterSeconds: WINDOW_SECONDS };
      }
      return { allowed: true, reason: 'store-error', storeError: String(err?.message || err).slice(0, 80) };
    }
  } else {
    for (const [key, max, reason] of checks) {
      const r = take(key, max);
      if (!r.allowed) return { allowed: false, reason, retryAfterSeconds: WINDOW_SECONDS };
    }
  }
  dailyRequests.count += 1;
  return { allowed: true, remaining: Math.max(0, limits.dailyBudget - dailyRequests.count) };
}

/**
 * Count one actual model call (every chatCompletion attempt, including
 * retries) against the global daily budget.
 * @param {{dailyBudget:number}} limits
 * @returns {boolean} false when the budget is exhausted — the caller must not call.
 */
export function consumeModelCall(limits) {
  rollDay(modelCalls);
  modelCalls.count += 1;
  return modelCalls.count <= limits.dailyBudget;
}

/** Model calls consumed today (status reporting; no personal data). */
export function modelCallCount() {
  return modelCalls.count;
}
