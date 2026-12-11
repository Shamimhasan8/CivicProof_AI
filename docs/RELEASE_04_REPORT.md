# CivicProof AI — Release 04 Report (Prompt 04: Supabase, Human Review, Audit, Voice)

**Branch:** `feature/civicproof-v2-human-review` (merged to `main`) · **Base:** `4ef3edf` (v2.2.0) · **Date:** 2026-12-11

## A. Executive verdict

**READY FOR CONTROLLED SYNTHETIC DEMONSTRATION.** The citizen-to-human-review workflow is implemented end-to-end (consent-gated redacted submission → transactional PostgreSQL storage behind verified RLS → assigned reviewer workspace → append-only opinions and audit chain → permitted citizen outcome) and every critical security repair is regression-tested. This is NOT production readiness for real citizen identity processing: no hosted Supabase exists (authentication/persistence are honestly DISABLED on the public deployment), the Presidio service and shared rate-limit store are local-verified only, live production LLM inference and neural embeddings remain unverified, and no independent security audit, penetration test, or Bangladesh privacy-law assessment exists.

## B. Critical repairs (audit P4-xx → resolution → evidence)

| Vulnerability | Resolution | Evidence |
| --- | --- | --- |
| P4-01 Presidio fail-open | Fail-closed on missing URL, missing token, unreachable service, invalid response schema, or failed operation when `PRESIDIO_REQUIRED=true`; the response schema itself is strictly validated | PRV-03…09 |
| P4-02 non-atomic/non-global rate limits | Validated Upstash REST pipelines `[[INCR,key],[EXPIRE,key,ttl,"NX"]]`; separate daily budgets (requests/LLM/embedding/transcription, retries counted); HMAC identifiers; malformed responses never bypass; `RATE_LIMIT_REQUIRED=true` blocks PAID providers on store failure | RL-01…07, AI-21b |
| P4-03 broad sessionStorage copy | Versioned strict allowlist (`civicproof-v2`: tri-state context + document flags ONLY); legacy keys actively removed on load; names/dates/questions/letters/OCR text never persisted | storage effect + migration code |
| P4-04 async races | Operation-generation guards + AbortController for assistant and OCR flows; session clear aborts in-flight work; the OCR timeout now genuinely bounds waiting and terminates a poisoned worker | app.tsx + ocr.mjs race design |
| P4-05 assistant smoke gap | `/api/assistant` fully smoke-tested: honest status, offline answer + no-store, empty-query 400, abstention gate, identifier-echo privacy, same-session burst; the smoke server runs with `AI_ENABLED=false` (a normal build/smoke never invokes a provider) | verify-production (35 checks) |
| P4-06 SQLite/D1 migration | New PostgreSQL migration, never executed blindly; applied to real PostgreSQL 16 (embedded) for testing | supabase/migrations/0001_human_review.sql |
| P4-07 no auth/review/audit/voice | All implemented (below) with honest disabled states | Sections C–E |

## C. Database and authentication

**Deployment status: NO hosted database exists** (no Supabase credentials in any environment of this project). What IS delivered and verified: the full PostgreSQL migration (8 tables, FKs, strict enums/CHECK constraints, 30-day retention, synthetic-only CHECK forcing `synthetic=true`), deny-by-default RLS on every table, trusted SECURITY DEFINER workflow functions (`submit_case`, `assign_reviewer`, `start_review`, `record_opinion`, `transition_case` — pinned search_path, fully qualified, execute granted to authenticated only), and a Supabase-auth shim test harness that runs the **entire 28-case permission matrix against real PostgreSQL 16** (`npm run test:rls` → `public/reports/supabase-rls.json`): cross-citizen denial, self-promotion denial, anonymous denial, owner-identity enforcement, idempotency, no-owner-status-updates, assignment scoping, opinion-before-start denial, append-only opinions AND audit events (verified unmodifiable even for admin), immediate revocation effects, hash-chain integrity, non-synthetic rejection, invalid-transition rejection, and zero-row rollback on failed submissions. Authentication: Supabase email OTP (`shouldCreateUser=false` — no self-registration), middleware session refresh (never the only boundary — every page/route/RLS independently verifies), login/callback/account pages, safe generic auth errors. The public demo remains fully usable without any credentials; review pages show the honest disabled state; no fake admin login and no mock dashboard exist anywhere.

## D. Human review

Consent-gated submission (reason, exact redacted preview, purpose, retention, synthetic notice, explicit consent checkbox; nothing auto-uploaded on uncertainty); strict payload allowlist validated twice (application + inside `submit_case`), registry-validated evidence references, server-generated `CP-XXXXXXXX` references, idempotency keys. State machine: SUBMITTED→IN_REVIEW→REVIEWED→CLOSED (+NEEDS_MORE_INFORMATION/WITHDRAWN/ARCHIVED) — actor-scoped in both layers; no approval-like state exists. Reviewer outcomes: five constrained recommendations (never government decisions, never rule-specialist verification). Admin dashboard: live DB-derived counts (legitimate empty state), case list/detail (redacted findings, opinions, append-only events, reviewer assignment/close/archive), reviewer management, admin-only full audit history (paginated, no public caching). Opinions and audit events are append-only by construction (no update/delete policy for ANYONE — admin included); corrections append new rows referencing the original. Browser session clear deletes nothing server-side.

## E. Voice

Recording UI with the privacy boundary disclosed BEFORE recording (audio goes to the external provider before redaction), explicit consent, 30-second cap, visible indicator, stop/cancel, microphone tracks always stopped, empty/oversized/unsupported/denied/failed handled. `POST /api/transcribe`: 1.5 MB multipart bound, MIME allowlist + container-signature validation, per-IP window + separate daily transcription budget, schema-validated responses, audio consumed in memory only, honest 503 (never a fake transcript). Providers: OpenAI Whisper-family (`AI_TRANSCRIPTION_MODEL`, default gpt-4o-mini-transcribe) or the free sandbox zai SDK. The transcript is editable and must be confirmed before entering the SAME redaction + evidence-grounded assistant pipeline. **Measured benchmark** (`npm run test:voice` → `public/reports/voice-evaluation.json`): 30 synthesized utterances (10 bn / 10 en / 10 banglish), honestly labeled as TTS speech with no human participants. Measured on the free sandbox provider (which hard-throttles bursts; 429s handled by backoff): **English WER 0.036 (7/10 transcribed, domain-term hits incl. errors like NID→"nicknames"), Bengali WER 1.337 (garbled English phonemes — the provider does NOT support Bengali speech), Banglish/code-switched WER 1.124 (poor)**; avg ASR latency 268–497 ms. These are MEASURED per-language results of the demonstration provider — never generalized into a multilingual claim; production must use an authorized speech provider and re-run the benchmark.

## F. AI and infrastructure

Production LLM: unverified (no credentials) — offline guidance retained; live verification remains the opt-in `npm run test:ai:live`. Neural embeddings: still unavailable; the labeled hashed fallback stays; one-embedder-per-index contract from Prompt 03 preserved (SEM-14…16). Presidio: local-verified only (23/23 pytest; response-schema validation now enforced in the client too); not deployed on the Vercel runtime. Shared rate-limit store: implemented + unit-tested against an injected transport double (pipeline format, global windows, malformed-response fail-closed, HMAC keys, budget separation); not configured in any real environment (per-instance windows, honestly labeled). Provider calls/cost: no paid calls anywhere; the sandbox zai calls in tests are free and labeled host-local.

## G. Evaluation summary (separate categories, no blended percentage)

| Category | Result |
| --- | --- |
| Deterministic suite (`npm test`) | **352/352** (60 historical preserved + 292; includes 18 new authorization/workflow cases) |
| Python privacy service (pytest) | **23/23** |
| Real-database RLS + workflow matrix | **28/28** (embedded PostgreSQL 16, auth shim, no mocks) |
| Image OCR benchmark (real execution) | name 19/20 · DOB 18/20 · classification 12/20 · 0 failures · avg ~294 ms (see `public/reports/ocr-evaluation.json`; synthesized clean-print fixtures — not real-document accuracy) |
| Privacy benchmark | unchanged pipeline from Prompt 03; re-measured in this session (report regenerated) |
| Speech benchmark | synthesized 10+10+10; bn measured unsupported by the sandbox provider; en/banglish per the generated report |
| Production smoke | 35 checks pass (15 citizen routes + 5 auth/admin routes + 404 + assets + evidence API + assistant API incl. privacy + rate-limit burst) |
| Browser interaction tests | NOT RUN (no Playwright in this environment) — reported, not claimed |

## H. Repository and deployment

GitHub `https://github.com/Shamimhasan8/CivicProof_AI` · branch `feature/civicproof-v2-human-review` → merged to `main`; canonical `https://civic-ten-nu.vercel.app/` verified after merge (footer + report revision match). Submission archive regenerated (includes `supabase/` migrations + new docs; no secrets, no caches, no private data).

## I. Judge demonstration (≈3 minutes)

1. Upload the fictional NID + passport samples → OCR + provenance badges + masked numbers.
2. Confirm fields → six-state comparison (name mismatch = DISCREPANCY).
3. Ask "amar passport hariye geche, NID er nam mile na, bank statement lagbe?" → per-sub-question findings, unsupported demand abstains.
4. Optional voice: consent → record → editable transcript → same pipeline.
5. Request Human Review → read the exact redacted preview → consent → case reference issued.
6. Sign in as the provisioned reviewer → assigned queue → start review → record opinion (append-only).
7. Sign in as the admin → live case counts → case detail (findings, opinions, audit chain) → assign/close.
8. Open /evaluation (machine-generated benchmarks incl. the real RLS matrix), /architecture, /security.

*(Steps 5–7 need Supabase credentials. On the public deployment those pages show the honest disabled state, and the static walkthrough in /evaluation + docs/HUMAN_REVIEW_WORKFLOW.md explains the workflow without representing it as live.)*

## J. Remaining blockers (complete disclosure)

No `NEXT_PUBLIC_SUPABASE_URL`/keys, no `SUPABASE_SERVICE_ROLE_KEY`, no hosted database (RLS results are real-local, not hosted-production); no `OPENAI_API_KEY` (production LLM + OpenAI transcription untested); no `VERCEL_TOKEN`; Presidio service + Upstash store not deployed (local/unit-verified only); Bengali speech unsupported by the measured sandbox provider; browser-level interaction tests not executed; image OCR benchmark uses synthesized clean prints (degradation variants included, real photographs untested); all 19 rule mappings remain drafts (0 specialist-reviewed).

## K. Handoff for Prompt 05 (docs/NEXT_PHASE_HANDOFF.md)

Prepared: 200-case independent full-system benchmark protocol, ten-person usability study protocol, k6 staging load-test plan, monitoring inventory, performance baselines, actual cost ledger (currently zero paid spend), specialist-review gap list, and final judge-demonstration requirements.
