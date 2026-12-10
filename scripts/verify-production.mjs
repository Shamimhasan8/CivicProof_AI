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
  { stdio: ['ignore', 'pipe', 'pipe'] }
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

  assert.equal(failures, 0, `${failures} production check(s) failed`);
  console.log(
    `Production verification passed: ${CITIZEN_ROUTES.length + 1} routes, 404 handling, ${5} static assets and the evidence API.`
  );
} finally {
  server.kill('SIGTERM');
  process.exitCode = failures > 0 ? 1 : 0;
}
