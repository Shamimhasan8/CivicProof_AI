# CivicProof AI — Infrastructure Matrix (Prompt 06, Phase 5)

**Generated:** 2026-12-11 · **Audited tree:** `main` @ `c822722` (v2.4.0) before this release · **Release:** v2.5.0

One row per external dependency. The four verification columns are reported as
SEPARATE facts — a local test never implies production verification, and a
missing credential never fails silently into a fake success.

| Service | Configuration | Local verification | Staging | Production | Required owner action |
| --- | --- | --- | --- | --- | --- |
| Vercel hosting (native Next.js) | Configured (repo connected; `vercel.json`) | `next build` clean | — | **Verified live** (https://civic-ten-nu.vercel.app/; HTTP + route smoke tests in `scripts/verify-production.mjs`) | None |
| Production LLM (OpenAI-compatible or sandbox zai) | NOT configured on the canonical deployment | Provider abstraction + validation suite (test doubles); **one sandbox live smoke test on glm-4-plus recorded** | None | **Unverified** — no production credentials; assistant runs in labeled offline mode | Set `AI_PROVIDER` + provider key in Vercel env → run `npm run test:ai:live` with a bounded budget → record model ID, latency, usage, cost |
| Neural embeddings | NOT configured (no provider) | Hashed-vector fallback measured (Hit@5 19/20 — parity with BM25) | None | **Unverified** — never claimed | Optional: evaluate a real multilingual embedding model only if a measured benefit over BM25/hashed-vector is expected; do not enable for feature count |
| Hosted Supabase (auth + PostgreSQL) | NOT configured | **Real PostgreSQL 16 RLS + activation-gate matrix 48/48** (embedded pgserver + Supabase auth shim, incl. migration 0002 closure); auth callback unit-regression 10/10 | None | **Unverified** — pages show honest disabled states; no hosted login exists | Create a staging project → apply `supabase/migrations/0001_human_review.sql` then `0002_security_closure.sql` → set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in Vercel env → provision synthetic citizen/reviewer/admin accounts → verify the Phase-4 workflow end-to-end in separate browser contexts |
| Upstash Redis (shared rate limiting) | NOT configured | Transport-level wire-format tests (documented `/pipeline` flat arrays, response validation, fail-closed paid blocking) | None | **Unverified** — production windows are per-instance only | Create a database → set `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (+ `RATE_LIMIT_HMAC_KEY`, optionally `RATE_LIMIT_REQUIRED=true`) → verify concurrency across instances |
| Hosted Presidio privacy service | NOT deployed (cannot run on the Vercel runtime) | Local pytest 23/23 (BD recognizers + service) | None | **Unverified** — JS recognizers are the production boundary; the app reports the service unavailable | Optional: host `services/privacy/` with authenticated HTTPS → set `PRESIDIO_SERVICE_URL`, `PRESIDIO_SERVICE_TOKEN`, optionally `PRESIDIO_REQUIRED=true` (fail-closed) |
| Bengali-capable transcription provider | NOT configured (sandbox zai provider only; measured NOT Bengali-capable) | 30-utterance benchmark: English 7/10 (WER 3.6%), Bengali 8/10 (WER 133.7%), Banglish 7/10 (WER 112.4%), 8 failures | None | **Unverified — Bengali voice must stay restricted** | Either contract a genuinely Bengali-capable provider and re-run the benchmark with denominators, or keep voice limited to English with the typed multilingual path primary |
| Monitoring (Sentry/Vercel analytics) | NOT configured | — | — | **Unverified** | Optional: configure with privacy-safe rules (no session replay, no request bodies, no sensitive routes) |
| OCR CDN assets (Tesseract language data) | Pinned public CDN URLs | Local OCR benchmark (name 19/20, DOB 18/20, ~294 ms) | — | **Works with network** — offline operation is never claimed | None |

## Mandatory fallback policy (unchanged, re-verified this release)

No blocked integration above is faked, mocked, or claimed as live. Every
unconfigured capability degrades to a clearly labeled disabled/offline state;
the mandatory build/test suite never invokes a paid provider; fail-closed
policies (`PRESIDIO_REQUIRED`, `RATE_LIMIT_REQUIRED` + paid providers) are
regression-tested. Exact secure configuration instructions live in
`.env.example` and `docs/OWNER_ACTIONS.md`.
