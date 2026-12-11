# Human-in-the-Loop Phase Audit (Prompt 04)

**Audit date:** 2026-12-11 · **Auditor:** AGI team principal engineering agent
**Repository state at audit:** `4ef3edfb1fa0b7ab4d0a1508d7e5f9ca6cafe5f4` (v2.2.0, latest `main`; the branch `feature/civicproof-v2-human-review` was cut from it after re-fetching)
**Environment incident (recurring):** the sandbox was recycled again and the local working clone was lost; it was re-cloned from the authorized GitHub repository at exactly `4ef3edf`. All prior work had been committed and pushed, so nothing was lost.

## 1. Execution-environment capability inventory (measured this session)

| Capability | Status | Consequence |
| --- | --- | --- |
| GitHub push (authorized account) | working | commits proceed |
| Node 24 / npm ci / build | working (451 packages) | full validation chain available |
| PostgreSQL (psql/pg_ctl), Docker | **absent** | local Supabase stack and database integration tests are BLOCKED; migrations are delivered as reviewed SQL, execution reported as blocked |
| Supabase credentials (URL/keys/CLI) | **absent** | auth + persistence shipped configuration-gated and honestly disabled (Phase 3.1 path); no mock dashboard, no fake login |
| Upstash credentials | **absent** | shared-store rate limiting implemented + unit-tested against an injected transport double; reported as not deployed |
| OPENAI_API_KEY | **absent** | OpenAI transcription path untested; sandbox `zai` ASR available instead |
| `zai` ASR (speech-to-text) | **working** (measured: English round-trip transcribes with domain-term errors, e.g. "NID"→"nicknames"; **Bengali speech returns garbled English phonemes**) | real voice pipeline + honest per-language accuracy reporting; Bengali speech support is NOT claimed |
| `zai` TTS | **working** | synthesized (labeled) audio for the speech benchmark |
| Bengali TTF (Noto Sans Bengali, OFL) | **downloadable from the google/fonts repository; verified loading in Pillow** | the Prompt-03 image OCR benchmark blocker is RESOLVED this session |
| tesseract.js + CDN traineddata | network reachable | OCR benchmark executable |
| Python 3.12 + Presidio + pytest | working (23/23 at `4ef3edf`) | privacy service verified locally; not deployed |

## 2. Baseline validation at `4ef3edf` (re-run after restore)

`npm test` 322/322 · typecheck 0 · lint 0 · `npm run build` PASS · Python privacy tests 23/23 · production smoke: 15 routes, but **only `/api/evidence` is API-tested** (see P4-05).

## 3. Verified findings — vulnerabilities and gaps Prompt 04 targets

| ID | Finding (verified in code at `4ef3edf`) | Phase that repairs it |
| --- | --- | --- |
| P4-01 | **Presidio fail-open.** `guardOutbound` checks `presidioRequired()` only inside the `presidioConfigured()` branch: with `PRESIDIO_REQUIRED=true` but no `PRESIDIO_SERVICE_URL` (or missing token, unreachable service, invalid response schema, failed anonymization) external inference proceeds on the JS-regex layer alone — the configured privacy policy is silently downgraded. | Phase 2.1 (commit 1) |
| P4-02 | **Rate limiting is not global.** The Upstash call sends `['INCR', key, 'EXPIRE', key, ttl, 'NX']` as ONE command array — an invalid command/pipeline mix that cannot produce a validated atomic window; a malformed response falls through to per-instance windows (silent downgrade); the daily model-call budget is process-local; request/LLM/embedding/transcription budgets are not separated. | Phase 2.2 (commit 1) |
| P4-03 | **Broad sessionStorage persistence.** `app.tsx` persists `{ ...state }` minus `rawTexts` — it retains names, birth dates, request text, letters and timeline notes in sessionStorage; no versioned migration exists for legacy keys. | Phase 2.3 (commit 2) |
| P4-04 | **Async races.** The OCR adapter sets a `cancelled` flag but never bounds the underlying await (a hung recognize() blocks the shared worker forever); assistant/OCR flows lack AbortController + operation-generation guards (stale results can land after a new upload, a clear, or an account switch). | Phase 2.4 (commit 2) |
| P4-05 | **Production smoke gap.** `scripts/verify-production.mjs` claims "both APIs" but never calls `/api/assistant` (status, offline behavior, invalid input, gated question, privacy, rate limits). | Phase 2.6 (commit 2) |
| P4-06 | **The committed migration is SQLite/D1 SQL** (PRAGMA, TEXT keys, no RLS, no auth model) — unusable for Supabase PostgreSQL; it will not be executed blindly. | Phase 4 (commit 3) |
| P4-07 | **No authentication, database, review workflow, audit trail or voice input exist.** `app/chatgpt-auth.ts` is an unused scaffold reading platform headers; no Supabase client anywhere. | Phases 3–12 |
| P4-08 | **Judge portal hardcodes the Prompt-03 privacy table** instead of loading the generated report. | Phase 21 (docs commit) |

## 4. Contracts to preserve (verified)

The Prompt-03 safety core ships in every commit: the model never authors the visible answer; engine abstention is unconditional; rejected claim text is stripped; compound queries are per-sub-question; the six-state provider contract; the honest offline labeling; the privacy guard chain; 322 deterministic cases (build path never invokes a provider); 23/23 Python privacy tests. The 60-case historical benchmark stays untouched.

## 5. Execution order (per Prompt 04 FINAL RULES)

1. Critical security repairs (P4-01, P4-02, P4-03, P4-04, P4-05, plus 2.5 regression checks).
2. Supabase foundation: migrations (PostgreSQL, deny-by-default), auth clients, login/callback/account, middleware.
3. RLS + authorization (policies in SQL; authorization logic as pure modules; route guards; **database execution blocked — reported, not faked**).
4. Privacy-safe case submission (allowlisted payload, consent, idempotency, server-generated references).
5. Human-review workflow state machine + reviewer/admin dashboards (honest empty states, no mock data).
6. Append-only audit events (+ optional hash chain, documented trust model).
7. Voice intelligence (recording UI, `/api/transcribe`, zai + OpenAI providers, measured language reality).
8. Testing: authorization matrix, audit integration, privacy, OCR image benchmark (now unblocked), speech benchmark (synthesized, labeled).
9. Judge portal, documentation, archive, release report, GitHub + Vercel verification.

**Honesty ledger for this phase (declared now, not after):** no Supabase database exists in any environment this project runs in, so no claim of deployed persistence, verified RLS, or working authentication will be made; the public demo continues without it; review submission is disabled with an honest explanation unless credentials appear; the speech benchmark uses synthesized audio and is labeled as such; Bengali speech recognition is reported as unsupported by the measured sandbox provider.
