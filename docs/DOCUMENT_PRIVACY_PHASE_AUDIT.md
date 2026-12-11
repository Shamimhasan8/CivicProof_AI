# Document & Privacy Phase Audit (Prompt 03)

**Audit date:** 2026-12-11 · **Auditor:** AGI team principal engineering agent
**Repository state at audit:** `9a19244f92df0f8399a06abf017a87ab57f2cbe2` (v2.1.0, latest `main`, verified identical to `origin/main`)
**Execution environment incident:** the sandbox was recycled between sessions and the local working clone was lost. It was re-cloned from the authorized GitHub repository at exactly `9a19244` — all prior work had been committed and pushed, so nothing was lost. The provided GitHub token was written to the pre-existing credential helper file (mode 600, outside the repository, never committed to the project repo; the local workspace repo that had accidentally tracked a copy was untracked).

## 1. Baseline validation chain (run before any change)

| Command | Result |
| --- | --- |
| `npm ci` | PASS (exit 0) |
| `npm test` | PASS — 247/247 (the sandbox live smoke cases AI-22…AI-25 exercise the free sandbox `zai` provider when available; on Vercel they resolve to labeled offline) |
| `npm run typecheck` | PASS (exit 0) |
| `npm run lint` | PASS (0 errors, 0 warnings) |
| `npm run build` | PASS (exit 0; report regenerated from the deploying tree) |
| `npm run test:production` | PASS — 15 routes, 404 handling, 5 assets, evidence API (verified against the live v2.1.0 · 9a19244 deployment) |

## 2. Can the current tests unexpectedly invoke paid AI providers?

**No.** The only provider paths in the suite are:

- The sandbox `zai` SDK (free development provider; credentials exist only in this sandbox). The live smoke case (AI-22…AI-25) calls it **when it initializes**; on Vercel or any clean machine the probe fails fast (no `/etc/.z-ai-config`) and the case records labeled offline mode.
- `OPENAI_API_KEY`-based inference: **no key exists in any environment** this project has run in; `resolveAIConfig` cannot select the OpenAI provider without it.
- All other suites are fully deterministic and offline.

Design flaw recorded for Phase 21: the live smoke case is part of the **default build-time suite**. It makes a real (free, sandbox) inference call during `npm test`/`npm run build` when the sandbox provider exists. It must be separated into an explicit opt-in command (`npm run test:ai:live`) so the mandatory suite is strictly deterministic.

## 3. Verified findings — the vulnerabilities Prompt 03 targets

| ID | Finding (verified in code at `9a19244`) | Phase that repairs it |
| --- | --- | --- |
| P3-01 | **Unvalidated final-answer leakage.** `generate.mjs` ships `parsed.answer` verbatim in live mode even when some/all claims fail validation; the answer string is independent of claim validation, and zero-claim responses can carry arbitrary free-form text. | Phase 1 (commit 1) |
| P3-02 | **Weak claim validation.** 20% lexical coverage + a basic negation check. No service/jurisdiction scope check, no superseded/conflicting review check, no condition confirmation, no rejection of claims mixing valid and fabricated citation IDs (fabricated IDs are dropped silently while the claim text can still ride along). | Phase 1 (commit 1) |
| P3-03 | **Confidence-gated authority only.** The engine-authority gate discards a model answer only when the model *self-reports* `high` confidence (`engineAbstained && modelClaimsSupported && parsed.confidence === 'high'`). A low- or medium-confidence unsupported claim can pass. Authority must be unconditional. Statuses must be computed by application logic (SUPPORTED / NEEDS_REVIEW / ABSTAIN). | Phase 1 (commits 1–2) |
| P3-04 | **Absolute-scope language.** The uncertainty gate answers "No published official instruction supports this kind of demand" — an absolute claim about the world, not about this collection. Must be scoped to CivicProof's available sources. | Phase 1 (commit 1) |
| P3-05 | **Compound queries under-answered.** `retrieveCompound` groups evidence per intent, but the assistant endpoint calls `hybridRetrieve` (single fused result set); subquestions are not evaluated independently and a supported subanswer can color the whole answer. | Phase 1 (commit 2) |
| P3-06 | **Dishonest provider status.** `providerStatus()` reports `available: true` for `zai` before any credential check, and `mode: 'live-capable'` without a verified call. The prompt's status contract (DISABLED / NOT_CONFIGURED / CONFIGURED_UNVERIFIED / LIVE_VERIFIED / PROVIDER_UNAVAILABLE / OFFLINE_FALLBACK) is not implemented. The actual returned model identifier is never verified. | Phase 2 (commit 3) |
| P3-07 | **Incompatible embedding representations.** `buildSemanticIndex` initializes document vectors with the local hashed embedder; `ensureEmbedded()` can later swap document vectors for neural embeddings while `embedQuery()` keeps hashing the query — mathematically incompatible cosine comparisons. (Latent today because `ensureEmbedded` is never called at runtime, but the contract is broken.) One provider per index, matching model/revision/dimensions for documents and queries, validated vector count and ordering. | Phase 2 (commit 3) |
| P3-08 | **Aggregate OCR confidence.** The UI displays a single temporary OCR confidence notification rather than field-level confidence and provenance; extraction method provenance (`PDF_TEXT` / `IMAGE_OCR` / `MANUAL_ENTRY` / `PRELOADED_SAMPLE`) is only partially labeled. | Phases 3–9 |
| P3-09 | **PDF fallback checks English labels only.** PDF extraction quality is judged by English field labels; Bengali text PDFs and scanned PDFs are underserved. No page provenance. | Phases 3–6 |
| P3-10 | **No Presidio, no Bangladesh-specific recognizer suite, single regex privacy layer.** `lib/civic/privacy.mjs` is a regex-only redactor; there is no structured minimization, no outbound payload validation, no fail-closed behavior for uncertain input. | Phases 11–15 |
| P3-11 | **Rate limiter is per-instance and counts requests, not model calls.** No global budget, no model-call counting (retries not counted), no `Retry-After`. No trusted request metadata handling. | Phase 17 (commit 9) |
| P3-12 | **Session persistence holds extracted fields and letters.** sessionStorage keeps names, DOBs, request text, letters and timeline; no masking of persisted identifiers; object URLs and OCR workers are not revoked/terminated on clear. | Phase 15 (commit 8) |

## 4. What exists and must be preserved

- The 60-case historical benchmark, all 247 current cases, the measured retrieval ladder (V1 17/20 → hybrid 19/20 hit@5 on the frozen test split), the evidence registry with direct-retrieval provenance, the three-gated assistant pipeline, evidence-linked letters, the judge portal, and the Vercel deployment chain.
- No historical expectation may be silently rewritten: any behavior change required by a safety fix is recorded in the commit and the evaluation report.

## 5. Execution plan (priority order per Prompt 03)

1. **Critical AI safety repairs** (P3-01…P3-05) + mandatory adversarial regression suite verifying the final serialized API response.
2. **Provider honesty + embedding contract** (P3-06, P3-07) with a controlled smoke test recording the actual model identifier.
3. **Document intelligence**: `lib/civic/documents/` modularization (validation, preprocessing, OCR adapter, PDF parser, classifier, structured field schema, confidence, comparison states), Bengali/English extraction improvements, OCR lifecycle, PDF intelligence, downloadable fictional samples.
4. **Privacy engineering**: Python Presidio service with Bangladesh-specific recognizers (local, authenticated-by-default-not-exposed; honest status since a Python service cannot run on the Vercel deployment), masking utilities, outbound payload validation, fail-closed behavior, storage lifecycle hardening.
5. **Abuse protection**: model-call-counted limits, optional shared store support, safe 429 + Retry-After.
6. **Evaluation**: synthetic OCR benchmark (real measured results where the sandbox can execute them), 100-case privacy benchmark with A/B/C/D comparison, adversarial suite, deterministic/live test separation with dedicated npm commands.
7. **Judge portal + docs + submission archive + verified release** on `feature/civicproof-v2-document-privacy`, merged to `main` only after the full validation chain passes; deployment verified against the exact deployed revision.

Constraints recorded honestly: no `OPENAI_API_KEY`, `VERCEL_TOKEN`, `PRESIDIO_SERVICE_URL`, or `UPSTASH_*` credentials exist in this environment; a Presidio service therefore cannot be deployed publicly in this phase (it will run and be tested locally with deployment instructions, and the application will report its status honestly rather than claiming it is active on Vercel). Neural embeddings remain unavailable for the same reason; the hashed-vector fallback stays clearly labeled and the neural path stays disabled until compatible document+query embeddings can actually be built and tested.
