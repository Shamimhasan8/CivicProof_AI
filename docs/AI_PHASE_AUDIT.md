# CivicProof AI — Priority 2 AI Phase Audit

**Audit date:** 2026-12-10 · **Auditor:** AGI team principal AI engineering agent
**Repository inspected at:** `7350fd8f2c0d8d087424510b438006e835becb14` (latest `main`, verified against `origin/main`)
**Prior release:** v2.0.0 · **Live deployment:** https://civic-ten-nu.vercel.app/ (verified 2026-12-10: footer `v2.0.0 · 7350fd8`, all 14 routes HTTP 200, unknown routes return genuine 404, deployed evaluation report 60/60 with `gitCommit 7350fd8`, `gitDirty false`)

> Note: the master execution prompt for this phase was truncated mid-Phase 7 ("Optional MMR … Start with" — the MMR λ value and any remaining phase text were cut off). This audit and the implementation follow the 18 numbered Priority 2 objectives in §4 of that prompt, which cover the full scope. λ is treated as configurable with a documented default.

## 1. Environment and capability findings

| Item | Finding |
| --- | --- |
| Node / npm | Node v24.23.0, npm 11.21.3 (repo `engines` says 22.x; all commands pass) |
| AI env vars | `OPENAI_API_KEY`, `AI_*`, `GITHUB_TOKEN`, `VERCEL_*` — **none present** in this execution environment. GitHub push uses the pre-configured credential helper file (mode 600, outside the repo) |
| Sandbox LLM | `z-ai-web-dev-sdk` (npm 0.0.18) **works in this sandbox**: `ZAI.create()` OK, `chat.completions.create` returns real completions (probe replied `PONG`) |
| Sandbox embeddings | The same SDK exposes **no embeddings API** (instance keys: `config, chat, audio, images, video, async, functions`) |
| Consequence | Real runtime LLM inference is demonstrable locally via the `zai` provider; production uses an OpenAI-compatible provider only when credentials exist; semantic retrieval cannot use neural embeddings in any currently available environment, so a clearly-labeled deterministic local fallback is required (never presented as a neural model) |

## 2. Baseline validation (run before any change)

| Command | Result |
| --- | --- |
| `npm ci` | PASS (exit 0; only `esbuild` postinstall warnings, no errors) |
| `npm test` | PASS — 60/60 benchmark cases + 6/6 API tests ("Safety and provenance regressions passed") |
| `npm run typecheck` | PASS (exit 0) |
| `npm run lint` | PASS (exit 0) |
| `npm run build` | PASS (exit 0; evaluation regenerated at build time) |

The 60-case historical benchmark stays the regression baseline for this phase. New suites are additive; no existing expected output may be overwritten to make new code pass.

## 3. Codebase inspection summary

- **`lib/civic/engine.mjs`** — deterministic engine, `VERSION 0.1.0`; 5 sources, 16 rules (`R01`–`R16`), partial tri-state already present in `applies()` (returns `null` for unknown age), but `defaultContext` defaults age to `'28'` and all booleans to `false`; `Number(context.age)` accepts `' '`→0 and decimals; `evaluateRequirements` uses document-value truthiness; `searchRequirements` is the V1 keyword retriever (single-highest-score behavior preserved as baseline); `compareFields` is conservative (name/DOB only, no fuzzy identity equivalence); `makeLetter` is the bilingual draft-letter template.
- **`app/api/evidence/route.ts`** — 12 KB body cap; actions `check` and `requirements`; GET returns registry with `model: 'none'`.
- **`tests/evaluate.mjs`** — 60 inline cases (20 DOC consistency, 15 COND, 15 UNCERTAIN abstention, 10 TEXT extraction) + registry assertions; regenerates `public/reports/evaluation.json`, `public/reports/source-registry.json`, `tests/fixtures/benchmark.json` at build time with git provenance (dirty flag scoped to source directories).
- **`tests/api.mjs`** — transpiles the route with the TypeScript compiler and exercises 6 contract cases; asserts hardcoded `rules.length === 16` and `model === 'none'` (to be replaced with invariants).
- **`lib/civic/release.mjs`** — APP_VERSION 2.0.0, CANONICAL_URL, build-time commit SHA injection via `NEXT_PUBLIC_GIT_COMMIT_SHA`.
- **Components** (`app.tsx`, `judge-portal.tsx`) — App Router views per `lib/civic/routes.mjs`; bilingual guided demo with synthetic samples; judge portal renders `/evaluation`, `/architecture`, `/security` from shared data.
- **Docs** — README, ARCHITECTURE, EVALUATION, DATA_PROVENANCE, SECURITY, RESPONSIBLE_AI, PROMPT_REGISTRY, DEPLOYMENT, SUBMISSION, TASKS, FOUNDATION_AUDIT all present and consistent with v2.0.0.

## 4. Official evidence access matrix (retrieval attempts, 2026-12-10)

| Target | Method(s) attempted | Result | Status recorded in registry |
| --- | --- | --- | --- |
| `epassport.gov.bd` instructions/notices 34/160/194/faqs 20/21/offline-form | WebFetch, `curl` (browser UA), headless Chrome (agent-browser) | **All denied at the Akamai edge** ("Access Denied", `errors.edgesuite.net` ref) — CDN-level block of this environment's IP, identical with a real Chrome fingerprint | `UNAVAILABLE_FROM_ENVIRONMENT` — not ingested; existing 2026-11-15 search-index excerpts for notices/160 and the offline form are preserved as historical snapshots |
| `dip.gov.bd` Citizen Charter (static page) | `curl -k` (sandbox TLS chain cannot verify this host's leaf certificate; read-only fetch) | **SUCCESS** — 261,160-byte HTML retrieved; full e-Passport service section extracted; page states its own last-update date (2026-11-17) | `DIRECTLY_RETRIEVED` with method + TLS caveat |
| DIP Citizen Charter **PDF** (linked from charter; national CMS object storage, Oct 2026 path) | `curl -sk` + `pdftotext` | **SUCCESS** — 11-page official charter PDF; corroborates the charter page and adds MRP fee figures | `DIRECTLY_RETRIEVED` (linked document) |
| SSD circular PDF (linked from charter, Dec 2024 path) | `curl -sk` + `pdftotext` | Retrieved but text layer uses a non-standard font encoding — content not reliably extractable | `UNAVAILABLE` (attachment only; no passage ingested) |
| `www.grs.gov.bd` | `curl` | **SUCCESS** — 195,049-byte page (fresh snapshot 2026-12-10) | `DIRECTLY_RETRIEVED` |
| `www.passport.gov.bd` (legacy MRP portal) | `curl` | Connection timeout | `UNAVAILABLE` — not ingested |
| `web.archive.org` snapshots | WebFetch, `curl` | Connect timeout | Not usable as a retrieval vehicle from this environment |
| `r.jina.ai` reader proxy | WebFetch | HTTP 401 | Not usable |
| Web search (indexed excerpts) | search function | Returns empty result sets for all queries today (worked 2026-11-15) | Limitation recorded; existing excerpts kept with their original retrieval date |

**Correction circular (18 February 2025):** the charter page and the charter PDF both name it precisely — স্বরাষ্ট্র মন্ত্রণালয় circular **৫৮.০০.০০০০.০৪৩.৯৯.০০২.২৪.(অংশ-২).৯৭, dated ১৮ ফেব্রুয়ারি ২০২৫** — for changed-information cases. This verifies the circular's existence, reference number, and date from a directly retrieved official document. **The circular's full text has still not been obtained** and R14 remains "needs official confirmation".

## 5. Findings and required engineering (tracked for resolution)

| ID | Finding | Phase that resolves it |
| --- | --- | --- |
| A2-01 | Registry totals are hardcoded assertions (`registered 5`, `rules 16`, …) in `tests/evaluate.mjs:36` and `tests/api.mjs:5` — brittle | Phase 2 (invariants: unique IDs, valid refs, hashes, allowlisted domains, explicit review states, dynamic counts, no discovery-only evidence used as rule support) |
| A2-02 | `defaultContext` defaults age to 28 and conditions to false — unsafe for general queries; `Number(age)` accepts whitespace→0 and decimals | Phase 3 (strict `parseAge`, explicit TRUE/FALSE/UNKNOWN, guided-demo context separated from ordinary-user context) |
| A2-03 | `evaluateRequirements` uses document-value truthiness instead of explicit boolean possession | Phase 3 |
| A2-04 | V1 keyword retrieval is single-highest-score, no ranking model; no Bengali/Banglish normalization layer | Phases 4–5 (normalization module + BM25 with measured V1 vs V2 comparison) |
| A2-05 | No semantic retrieval; no hybrid fusion; no reranking | Phases 6–7 |
| A2-06 | No LLM integration at all (`model: 'none'`); no structured output, claim validation, citation validation, uncertainty gate, or pre-inference privacy redaction | Phases 10–15 |
| A2-07 | Clarification letter cites sources but not evidence passages per requirement | Phase 16 |
| A2-08 | Evaluation report measures the deterministic suite only; no retrieval/generation evaluation | Phase 17 |
| A2-09 | Judge-facing docs describe the deterministic system only | Phase 18 |
| A2-10 | NID/BRC age boundary previously sourced from the checklist excerpt only; charter direct passage resolves the 18–20 either/NID-or-BRC detail; lost-passport GD and re-issue form-page rules now have direct charter support | Phase 2 (registry expansion) |

## 6. Execution plan

Phase 2 evidence registry (Zod schemas, provenance, hashes, structure-aware chunking, invariant tests) → Phase 3 three-valued rules → Phase 4 multilingual normalization → Phase 5 BM25 → Phase 6 semantic retrieval (provider abstraction + labeled local fallback) → Phase 7 hybrid RRF + rerank + optional MMR → Phases 8–9 intent + compound queries → Phases 10–11 server-side LLM + structured output → Phases 12–15 claim/citation validation, gates, redaction → Phase 16 evidence-linked letters → Phase 17 evaluation suites → Phase 18 docs/portal → final verification, deploy, live checks.

Each phase lands as a separate commit, pushed immediately, with the full validation suite green before continuing.

## 7. Resolution record (2026-12-10)

| Finding | Resolution | Commit |
| --- | --- | --- |
| A2-01 hardcoded registry totals | Replaced by Zod schemas + invariant suite (REG-01…REG-08) and dynamic-count assertions; api.mjs asserts no-shrink instead of a fixed 16 | `4c98621` |
| A2-02 unsafe defaults (age 28, false booleans, `Number(age)` whitespace→0) | Strict `parseAge`, tri-state `applies`, `conditionStates`, separate `GUIDED_DEMO_CONTEXT` / `ORDINARY_USER_CONTEXT`; workspace starts UNKNOWN (41 cases) | `8bc27e4` |
| A2-03 document-value truthiness | Possession requires explicit `true` (LOG-POS-01/02) | `8bc27e4` |
| A2-04 V1 keyword single-match, no multilingual layer | `lib/civic/lang.mjs` (versioned alias dictionary, clitic tolerance, negation preservation) + BM25 over the evidence corpus; V1 preserved as baseline; measured V1 17/20·0.775 → V2 19/20·0.95 on test | `a76ccd8`, `c70adb2` |
| A2-05 no semantic/hybrid/rerank | Semantic provider abstraction with labeled 1024-dim hashed fallback (0.1 noise floor), versioned manifest; RRF k=60 fusion, deterministic reranker, optional MMR λ=0.7; V3 hybrid dev 20/20·0.963, test 19/20·0.95 | `5f158aa`, `d35fa5f` |
| A2-06 no LLM integration | Server-side provider abstraction (OpenAI-compatible + sandbox zai), structured output with Zod + one retry, claim/citation validation, three gates (uncertain, no-evidence, engine-authority), pre-inference redaction, rate limits + daily budget; live inference verified on glm-4-plus in the sandbox build; labeled offline mode otherwise; no mock anywhere | `c5fd9ae` |
| A2-07 letters cite sources only | Letters quote verbatim registry passages (clause + truncated quote), registry-verified in tests | `f20d646` |
| A2-08 evaluation measures deterministic suite only | 187 additional cases across 9 suites; report now carries the measured retrieval ladder + AI status with build-time provenance | `d362279` |
| A2-09 judge docs describe the deterministic system only | ARCHITECTURE/EVALUATION/SECURITY/PROMPT_REGISTRY/README/DATA_PROVENANCE + all three portal pages updated for the deployed RAG + AI layer | this commit |
| A2-10 NID/BRC boundary from excerpt only | Directly retrieved charter passages (EV-D02/EV-D03) resolve the 18–20 either/NID-or-BRC detail; lost-passport GD, re-issue form pages, NOC, MRP timelines and the handwritten prohibition gained direct evidence (R17–R19 added) | `4c98621` |

Post-implementation notes: the semantic noise floor (introduced to stop gibberish queries returning "evidence") removed a sub-floor match that had produced an inflated 20/20 hybrid test score; the honest value (19/20, documented miss on a Bengali morphological variant) is reported instead. The rate-limiter sweep bug (limits never enforced) and the attempts-counter bug were found by the new suites and fixed.
