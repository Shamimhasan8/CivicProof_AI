/**
 * Best-effort in-memory rate limiting and budget control for AI inference.
 *
 * Scope and honesty note: counters live in the server process. On a
 * serverless platform each instance keeps its own window, so these limits are
 * per-instance protections against runaway loops and casual abuse — not a
 * durable global quota. Durable enforcement would require a shared store,
 * which the current deployment deliberately avoids (privacy: no raw queries
 * or user identifiers are persisted anywhere, and rate-limit keys are hashed).
 */
import { createHash } from 'node:crypto';

const WINDOW_MS = 60 * 60 * 1000; // rolling hour
const DAY_MS = 24 * 60 * 60 * 1000;
const buckets = new Map(); // key → { count, resetAt }
const daily = { key: 'global-day-' + new Date().toISOString().slice(0, 10), count: 0 };

function hashKey(kind, id) {
  return kind + ':' + createHash('sha256').update(String(id)).digest('hex').slice(0, 16);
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

/** Periodic sweep so the map stays bounded: drop only EXPIRED buckets. */
function sweep() {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}

/**
 * Consume one AI request slot for this session/IP and check the daily budget.
 * @param {{sessionId?:string, ip?:string, limits:{maxRequestsPerSession:number,maxRequestsPerIp:number,dailyBudget:number}}} args
 */
export function consumeAIRequest({ sessionId, ip, limits }) {
  sweep();
  const today = new Date().toISOString().slice(0, 10);
  if (daily.key !== 'global-day-' + today) { daily.key = 'global-day-' + today; daily.count = 0; }
  if (daily.count >= limits.dailyBudget) {
    return { allowed: false, reason: 'daily-budget', retryAfterSeconds: 3600 };
  }
  if (sessionId) {
    const r = take(hashKey('session', sessionId), limits.maxRequestsPerSession);
    if (!r.allowed) return { allowed: false, reason: 'session-limit', retryAfterSeconds: 3600 };
  }
  if (ip) {
    const r = take(hashKey('ip', ip), limits.maxRequestsPerIp);
    if (!r.allowed) return { allowed: false, reason: 'ip-limit', retryAfterSeconds: 3600 };
  }
  daily.count += 1;
  return { allowed: true, remaining: Math.max(0, limits.dailyBudget - daily.count) };
}

/** Test-only reset. */
export function resetLimitsForTest() {
  buckets.clear();
  daily.count = 0;
}
