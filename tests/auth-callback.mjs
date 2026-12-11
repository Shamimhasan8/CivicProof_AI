/**
 * Auth callback regression tests (Prompt 06, Phase 1.1).
 *
 * Executes the REAL route logic (app/auth/callback/route.ts) — the file is
 * transformed to plain ESM with its two imports pointed at local stubs. No
 * network, no credentials. Verifies:
 *  - successful exchange: session cookies attached to the OUTGOING redirect
 *  - failed exchange: NO cookies, honest login error redirect
 *  - open-redirect probes (`//evil.com`, `\evil.com`, control chars, >200
 *    chars, absolute URL) all replaced with `/account`
 *  - protocol-relative `next` never reaches Location off-origin
 *  - provider error / missing code / unconfigured honest redirects
 *
 * Run: node tests/auth-callback.mjs
 */
import { readFileSync } from 'node:fs';
import { writeFile, mkdir, rm } from 'node:fs/promises';

const count = { passed: 0, failed: 0, cases: [] };
function check(id, ok, detail = '') {
  count.cases.push({ id, passed: !!ok, detail: String(detail).slice(0, 160) });
  if (ok) count.passed += 1; else count.failed += 1;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + id + (ok ? '' : '  :: ' + detail));
}

const ts = readFileSync('app/auth/callback/route.ts', 'utf8');

function makeRequest(origin, params) {
  const u = new URL(origin + '/auth/callback');
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  return { nextUrl: u, url: u.toString(), cookies: { getAll: () => [] } };
}

async function buildRoute() {
  const tmp = 'tmp/auth-callback-test';
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp + '/stubs', { recursive: true });

  // next/server stub: NextResponse.redirect records Location + Set-Cookie jar.
  await writeFile(tmp + '/stubs/next-server.mjs', `
export const NextResponse = {
  redirect(location) {
    const headers = new Headers({ location: String(location) });
    const jar = [];
    return {
      status: 307,
      headers,
      cookies: { set: (n, v, o) => jar.push({ name: n, value: v, options: o }),
                 get attached() { return jar; } },
    };
  },
  json(body, init) { return { status: init?.status || 200, body }; },
};
`);

  // @supabase/ssr stub: the client sets cookies through the cookies.setAll
  // hook during exchangeCodeForSession, exactly like the real SDK.
  await writeFile(tmp + '/stubs/supabase-ssr.mjs', `
export function createServerClient(url, key, { cookies }) {
  return {
    auth: {
      exchangeCodeForSession: async (code) => {
        const result = globalThis.__exchangeResult;
        if (result && result.error) return { error: result.error };
        // Success path: the real SDK emits session cookies via setAll.
        cookies.setAll([
          { name: 'sb-auth-token', value: 'session-' + code, options: { httpOnly: true } },
        ]);
        return { error: null };
      },
    },
  };
}
`);

  // Route under test: same source, imports rewritten, TS types erased.
  const js = ts
    .replace("import { NextResponse, type NextRequest } from 'next/server';",
      "import { NextResponse } from './stubs/next-server.mjs';")
    .replace("import { createServerClient } from '@supabase/ssr';",
      "import { createServerClient } from './stubs/supabase-ssr.mjs';")
    .replace(/export async function GET\(request: NextRequest\)/,
      'export async function GET(request)')
    .replace(/function safeInternalPath\(value: string \| null\): string \| null \{/,
      'function safeInternalPath(value) {')
    .replace(/let cookiesToSet: \{ name: string; value: string; options: Record<string, unknown> \}\[\] = \[\];/,
      'let cookiesToSet = [];')
    // Generic TS type annotation on the rewrite target line.
    .replace(/let cookiesToSet: [^\n]*\[\] = \[\];/, 'let cookiesToSet = [];')
    .replace(/\{ name: string; value: string; options: Record<string, unknown> \}/g, '');
  await writeFile(tmp + '/route-under-test.mjs', js);
  return import('../' + tmp + '/route-under-test.mjs');
}

async function run() {
  const origin = 'https://civicproof.example';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'pk-demo';
  globalThis.__exchangeResult = null;

  const { GET } = await buildRoute();

  // ── Successful exchange ──────────────────────────────────────────────
  let res = await GET(makeRequest(origin, { code: 'good-code', next: '/account' }));
  check('AUTH-01 successful exchange redirects to the internal next path',
    res.headers.get('location') === origin + '/account', res.headers.get('location'));
  check('AUTH-02 session cookies ride on the OUTGOING redirect response',
    res.cookies.attached.length === 1 && res.cookies.attached[0].name === 'sb-auth-token',
    'attached=' + JSON.stringify(res.cookies.attached.map((c) => c.name)));

  // ── Failed exchange: never looks signed in ───────────────────────────
  globalThis.__exchangeResult = { error: { message: 'invalid_grant' } };
  res = await GET(makeRequest(origin, { code: 'bad-code', next: '/account' }));
  check('AUTH-03 failed exchange redirects to the login error page',
    res.headers.get('location') === origin + '/login?error=invalid_code', res.headers.get('location'));
  check('AUTH-04 failed exchange attaches NO cookies',
    res.cookies.attached.length === 0, 'attached=' + res.cookies.attached.length);

  // ── Open-redirect probes ──────────────────────────────────────────────
  globalThis.__exchangeResult = null;
  const probes = ['//evil.com/x', '\\\\evil.com', '/ok?' + 'a'.repeat(210), '/\u0001x', 'https://evil.com'];
  let unsafe = '';
  for (const next of probes) {
    const r = await GET(makeRequest(origin, { code: 'good-code', next }));
    const loc = r.headers.get('location') || '';
    if (loc !== origin + '/account') { unsafe = next + ' → ' + loc; break; }
  }
  check('AUTH-05 all 5 open-redirect probes replaced with /account', !unsafe, unsafe);

  res = await GET(makeRequest(origin, { code: 'good-code', next: '//evil.com' }));
  check('AUTH-06 protocol-relative next never leaves the origin',
    !(res.headers.get('location') || '').includes('evil.com'), res.headers.get('location'));

  // Legitimate deep links still pass through.
  res = await GET(makeRequest(origin, { code: 'good-code', next: '/review' }));
  check('AUTH-07 legitimate internal next preserved', res.headers.get('location') === origin + '/review',
    res.headers.get('location'));

  // ── Honest error states ───────────────────────────────────────────────
  res = await GET(makeRequest(origin, { error_description: 'access denied' }));
  check('AUTH-08 provider error → login?error=auth_failed',
    res.headers.get('location') === origin + '/login?error=auth_failed', res.headers.get('location'));

  res = await GET(makeRequest(origin, {}));
  check('AUTH-09 missing code → login?error=missing_code',
    res.headers.get('location') === origin + '/login?error=missing_code', res.headers.get('location'));

  const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  res = await GET(makeRequest(origin, { code: 'good-code' }));
  check('AUTH-10 unconfigured deployment → login?error=unconfigured',
    res.headers.get('location') === origin + '/login?error=unconfigured', res.headers.get('location'));
  process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl;

  console.log(`\nauth-callback: ${count.passed}/${count.passed + count.failed} passed`);
  process.exitCode = count.failed ? 1 : 0;
}

run().catch((e) => { console.error(e); process.exitCode = 1; });
