import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { CITIZEN_ROUTES } from '../lib/civic/routes.mjs';

/**
 * Production smoke test. Run `npm run build` first, then `npm run test:production`.
 *
 * Boots the built Next.js server on a free loopback port and verifies:
 *  - the root page and every citizen route respond 200 with app content;
 *  - an unknown route returns a genuine 404;
 *  - static artifacts (evaluation report, source registry, samples, submission
 *    package) are downloadable;
 *  - the evidence API serves its registry, abstains on unsupported requests and
 *    rejects unsupported actions.
 *
 * Any failure prints FAIL and exits nonzero.
 */

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const port = await freePort();
const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    // The smoke test runs the DEPLOYED configuration shape: deterministic
    // offline assistant answers. Live-provider verification is the separate
    // opt-in `npm run test:ai:live` — a normal build/smoke never invokes a
    // model provider (free or paid).
    env: { ...process.env, AI_ENABLED: 'false' },
  }
);

let failures = 0;
const check = (name, condition, detail = '') => {
  if (condition) {
    console.log('PASS', name);
  } else {
    failures += 1;
    console.error('FAIL', name, detail);
  }
};

try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Production server startup timed out')),
      30000
    );
    let output = '';
    server.stdout.on('data', (chunk) => {
      output += String(chunk);
      if (output.includes('Ready')) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.stderr.on('data', (chunk) => process.stderr.write(chunk));
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited before verification: ${code}`));
    });
  });

  const origin = `http://127.0.0.1:${port}`;

  for (const path of ['/', ...CITIZEN_ROUTES]) {
    const response = await fetch(origin + path, { signal: AbortSignal.timeout(10000) });
    const body = await response.text();
    check(
      `route ${path}`,
      response.status === 200 && body.includes('CivicProof'),
      `status ${response.status}`
    );
  }

  // Human-review workflow routes render honestly (unconfigured on this
  // deployment shape: no fake login, no mock dashboard).
  for (const authPath of ['/login', '/account', '/admin', '/review', '/auth/callback?error=missing_code']) {
    const response = await fetch(origin + authPath, { signal: AbortSignal.timeout(10000), redirect: 'manual' });
    check(
      `route ${authPath} renders honestly`,
      response.status === 200 || response.status === 307 || response.status === 302,
      `status ${response.status}`
    );
  }

  const missing = await fetch(origin + '/this-route-does-not-exist', {
    signal: AbortSignal.timeout(10000),
  });
  check('unknown route returns 404', missing.status === 404, `status ${missing.status}`);

  for (const asset of [
    '/reports/evaluation.json',
    '/reports/source-registry.json',
    '/samples/synthetic-nid.png',
    '/samples/synthetic-passport.txt',
    '/reports/CivicProof_Submission_Package.zip',
  ]) {
    const response = await fetch(origin + asset, { signal: AbortSignal.timeout(10000) });
    check(`asset ${asset}`, response.status === 200, `status ${response.status}`);
  }

  const registryResponse = await fetch(origin + '/api/evidence', {
    signal: AbortSignal.timeout(10000),
  });
  const registry = await registryResponse.json();
  check(
    'GET /api/evidence serves the registry',
    registryResponse.status === 200 &&
      Array.isArray(registry.sources) &&
      Array.isArray(registry.rules) &&
      registry.model === 'none',
    `status ${registryResponse.status}`
  );

  const checkResponse = await fetch(origin + '/api/evidence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'check', query: 'A bank statement', context: {} }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await checkResponse.json();
  check(
    'request checker abstains on unsupported demand',
    checkResponse.status === 200 && result.status === 'Needs official clarification',
    `status ${checkResponse.status}`
  );

  const rejected = await fetch(origin + '/api/evidence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'approve', query: 'test' }),
    signal: AbortSignal.timeout(10000),
  });
  check(
    'unsupported API action rejected',
    rejected.status === 400,
    `status ${rejected.status}`
  );

  // ── Assistant API smoke tests (Phase 2.6: both APIs are now verified) ──
  const assistantStatus = await fetch(origin + '/api/assistant', { signal: AbortSignal.timeout(10000) });
  const statusBody = await assistantStatus.json();
  check(
    'GET /api/assistant reports the honest AI state',
    assistantStatus.status === 200 &&
      ['DISABLED', 'NOT_CONFIGURED', 'CONFIGURED_UNVERIFIED', 'LIVE_VERIFIED', 'PROVIDER_UNAVAILABLE'].includes(statusBody.ai.state) &&
      !JSON.stringify(statusBody).match(/sk-[a-zA-Z0-9]{10,}/),
    `state ${statusBody.ai?.state}`
  );

  const validQ = await fetch(origin + '/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', context: { lost: true } }),
    signal: AbortSignal.timeout(15000),
  });
  const validBody = await validQ.json();
  check(
    'POST /api/assistant answers a valid question deterministically (offline smoke configuration)',
    validQ.status === 200 &&
      validBody.mode === 'offline' &&
      (validBody.answer || '').length > 20 &&
      Array.isArray(validBody.evidence) && validBody.evidence.length > 0 &&
      validQ.headers.get('cache-control') === 'no-store',
    `status ${validQ.status} mode ${validBody.mode}`
  );

  const invalidQ = await fetch(origin + '/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '' }),
    signal: AbortSignal.timeout(10000),
  });
  check(
    'POST /api/assistant rejects an empty query',
    invalidQ.status === 400,
    `status ${invalidQ.status}`
  );

  const gatedQ = await fetch(origin + '/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'A bank statement for my passport' }),
    signal: AbortSignal.timeout(10000),
  });
  const gatedBody = await gatedQ.json();
  check(
    'POST /api/assistant abstains on an unsupported demand',
    gatedQ.status === 200 && gatedBody.mode === 'gated' && gatedBody.findingStatus === 'ABSTAIN',
    `status ${gatedQ.status} mode ${gatedBody.mode}`
  );

  const privacyQ = await fetch(origin + '/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'NID 1998745612345 দিয়ে হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', context: { lost: true } }),
    signal: AbortSignal.timeout(15000),
  });
  const privacyBody = await privacyQ.json();
  check(
    'POST /api/assistant privacy: raw identifiers never echo back',
    privacyQ.status === 200 && !JSON.stringify(privacyBody).includes('1998745612345'),
    `status ${privacyQ.status}`
  );

  // Rate-limit behavior: a burst of same-session requests must either be
  // limited (429 + Retry-After) or served — never crash — and the per-session
  // window must be observable without paid providers being invoked.
  const burst = [];
  for (let i = 0; i < 14; i++) {
    burst.push(
      fetch(origin + '/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'ফি কত', sessionId: 'verify-burst' }),
        signal: AbortSignal.timeout(15000),
      })
    );
  }
  const burstResponses = await Promise.all(burst);
  const limited = burstResponses.find((r) => r.status === 429);
  check(
    'POST /api/assistant rate limiting behaves safely under a same-session burst',
    burstResponses.every((r) => r.status === 200 || r.status === 429) &&
      (!limited || (limited.headers.get('retry-after') || '').length > 0),
    `statuses ${[...new Set(burstResponses.map((r) => r.status))].join('/')}`
  );

  assert.equal(failures, 0, `${failures} production check(s) failed`);
  console.log(
    `Production verification passed: ${CITIZEN_ROUTES.length + 1} routes, 404 handling, ${5} static assets, the evidence API and the assistant API (status, offline answer, invalid input, abstention, privacy, rate-limit burst).`
  );
} finally {
  server.kill('SIGTERM');
  process.exitCode = failures > 0 ? 1 : 0;
}
