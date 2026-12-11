# CivicProof AI — Release 03 Report (Prompt 03: Document Intelligence & Privacy)

**Release branch:** `feature/civicproof-v2-document-privacy` (merged to `main` for deployment)
**Base inspected:** `9a19244` (v2.1.0) · **Date:** 2026-12-11

## A. Executive verdict

**READY FOR SYNTHETIC DEMONSTRATION.** Every critical AI-safety vulnerability identified in the audit is fixed and regression-tested; the privacy pipeline is measured on a 100-case fictional benchmark with zero outbound leakage; Presidio with Bangladesh recognizers is implemented, tested (23/23 pytest) and verified locally. This is NOT production readiness for real citizen identity processing — the demo remains synthetic-only, all rule mappings are drafts pending specialist review, and no government approval, legal compliance certification, or independent security audit exists.

## B. Critical safety fixes (audit → resolution → regression evidence)

| Vulnerability (P3-xx from docs/DOCUMENT_PRIVACY_PHASE_AUDIT.md) | Resolution | Evidence |
| --- | --- | --- |
| P3-01 unvalidated final-answer leakage | The model NEVER authors the visible answer: answers are composed deterministically from validated claims + verbatim evidence, or from a safe template; rejected claim text is stripped from every response field | ADV-01, ADV-12 (final serialized response verified) |
| P3-02 weak claim validation | Citation existence/provision, whole-claim rejection on mixed fabricated IDs, review-status gate, service-scope check, lexical grounding (labeled heuristic, not entailment), negation check, condition confirmation, exception retention | ADV-02/03, SEM-14…16, ADV-05 |
| P3-03 confidence-gated authority | Authority is unconditional: any engine abstention discards the entire model contribution regardless of reported confidence; finding status (SUPPORTED/NEEDS_REVIEW/ABSTAIN) computed by application logic only | ADV-04 (low-confidence case), AI-12/13 |
| P3-04 absolute-scope language | Abstentions scoped to "CivicProof's available source collection" in both languages | CQA-06 |
| P3-05 compound under-answering | Compound queries take a deterministic per-sub-question path with NO model call; a supported part never supports the whole; unsupported demands get their own ABSTAIN sub-finding | CQA-01…07 |
| P3-06 dishonest provider status | Six-state contract (DISABLED/NOT_CONFIGURED/CONFIGURED_UNVERIFIED/LIVE_VERIFIED/PROVIDER_UNAVAILABLE + OFFLINE_FALLBACK); rendering status makes no inference; the actual model identifier returned by the provider is recorded on real calls; sandbox verification is explicitly labeled host-local, never "production inference" | provider.mjs + GET /api/assistant |
| P3-07 incompatible embeddings | One explicit embedder per index embeds documents AND queries; wrong count/dimensions refuse at build time; the old vector-swap path is deleted | SEM-14/15/16 (neural doubles prove the contract) |
| P3-11 request-counted limits | Model calls counted separately from requests (retries included); shared-store (Upstash) support when configured, per-instance windows otherwise, 429 + Retry-After, hashed keys | AI-20/21/21a/21b, PRV-03 |
| P3-12 storage/persistence boundary | Masked document numbers with session-local reveal; extraction-method provenance; worker termination + metadata clear on session clear | DOC-MSK-01…04, app session-clear |

## C. Document intelligence

Modules under `lib/civic/documents/`: file validation (magic-byte signatures, MIME allowlist, size/dimension/page/character bounds — a renamed PDF is rejected), image-quality heuristics (contrast σ, gradient sharpness, resolution), OCR adapter (shared worker, no-overlap, cancellation, timeout, pinned CDN), PDF intelligence (field coverage across pages by Bengali OR English labels, scanned-PDF OCR bounded to 2 pages, page provenance), document classification (NID/Passport/Other/Unknown from multi-signal text — upload-slot mismatch reported; never an authenticity or fraud claim), structured extraction (Zod schema; Bengali/English/mixed labels incl. নামঃ visarga form; Bengali numerals; duplicate candidates kept visible; missing values never invented; word-level confidence when OCR provides it, otherwise explicitly "Confidence unavailable"), six-state comparison (CONSISTENT/DISCREPANCY/MISSING/UNCONFIRMED/AMBIGUOUS/INVALID_FORMAT; document numbers never cross-compared; minimal findings only to the assistant), masking utilities. Suite: 49 document-intelligence cases (DOC-*). **Not executed:** the synthetic-image OCR accuracy benchmark (Phase 19) — blocked because tesseract.js in Node requires CDN traineddata downloads at benchmark time; browser OCR execution remains demonstrated interactively in the judge flow, and this gap is stated rather than papered over.

## D. Privacy results (measured, 100 fictional cases; `npm run test:privacy`)

| System | Outbound leak rate | False positives (clean cases) | Avg latency |
| --- | --- | --- | --- |
| A — JavaScript regex redaction (previous boundary) | 20/71 (28.2%) | 2/29 | 0.02 ms |
| B — A + outbound defensive scrub | 20/71 (28.2%) | 2/29 | 0.01 ms |
| C — Presidio + Bangladesh recognizers (local service) | 4/71 (5.6%) | 0/29 | 2.33 ms |
| D — Full defense-in-depth pipeline (deployed guard) | **0/71 (0.0%)** | 2/29 | 2.19 ms |

Presidio service: `presidio-analyzer/anonymizer 2.2.358`, pattern-only (no NLP model, no external NER — input never leaves the trust boundary), bearer-authenticated FastAPI, Docker + README. Recognizers: NID (10/13/17 digits, ASCII/Bengali/mixed, separators), passport (case-aware context boosting), birth registration, BD phones, DOB (ISO+DMY, Bengali digits), labeled persons/addresses, emails, URLs, application references; offsets map to the original text. **Deployment status:** the service runs locally (verified; 23/23 pytest including auth, placeholders, oversized-input rejection); it is NOT deployed on Vercel (Python runtime) — the app calls it only when `PRESIDIO_SERVICE_URL` is set and reports status honestly. Zero leakage applies to this test set only — it is not proof that all real-world PII is detectable.

## E. Runtime AI

Provider `zai` (sandbox SDK, host-local demonstration — never reported as production inference), model **glm-4-plus** recorded from the provider response. Live verification: controlled smoke replies PONG and records the model; end-to-end live answers are deterministically composed, claim-validated, engine-statused, and privacy-guarded. Embeddings: no provider in any environment — the labeled hashed-vector fallback remains, and the neural path stays disabled until compatible document+query embeddings can be built and tested. Live inference is verified in this environment via the opt-in `npm run test:ai:live` (3-call budget); the mandatory suite is strictly deterministic and offline-compatible.

## F. Testing (separated: offline vs live, per Phase 21)

- `npm test` — **322/322 deterministic** (60-case historical benchmark preserved unchanged + 262 new cases across 11 suites: registry, logic, language, retrieval, semantic, hybrid, compound, AI, adversarial, letters, documents, privacy-guard).
- `python -m pytest services/privacy/tests` — **23/23**.
- `npm run test:ai:live` — opt-in live verification (bounded, authorized, honest SKIP when unconfigured).
- `npm run test:privacy` — measured benchmark above; results committed to `public/reports/privacy-evaluation.json`.
- `npm run typecheck` / `lint` / `build` — all pass; the build regenerates the evaluation report from the deploying tree.
- Skipped/not run: image OCR benchmark (blocked, stated above); Playwright browser interaction tests (not installed in this environment; production smoke tests cover routes/APIs/artifacts).

## G. Repository and deployment

GitHub `https://github.com/Shamimhasan8/CivicProof_AI` · branch `feature/civicproof-v2-document-privacy` (all commits pushed as the authorized account) → merged to `main` for deployment · canonical `https://civic-ten-nu.vercel.app/` (verified after merge with the exact deployed revision recorded in the footer and `public/reports/evaluation.json` provenance). Presidio service: local verification only — publicly NOT deployed, and never claimed to be.

## H. Judge demonstration

1. Download the fictional NID/passport samples (PNG/PDF/TXT) from the document page.
2. Upload the synthetic NID — real OCR runs in your browser (provenance badge: Live image OCR).
3. Inspect extracted fields: word-level confidence, page provenance, masked document number (reveal is session-local).
4. Upload the synthetic passport; the classifier labels both documents (a passport in the NID slot is flagged as a mismatch — never as fraud).
5. Confirm fields → six-state structured comparison (Amina Rahman vs Amina Rahaman = DISCREPANCY, human review, no allegation).
6. Ask the assistant in Banglish ("amar passport hariye geche, NID er nam mile na, bank statement lagbe?") — each sub-question evaluated separately, the unsupported bank-statement demand abstains with a scoped statement.
7. Ask in English/Bengali — validated claims with verbatim evidence excerpts; try "a bank statement" alone to see the abstention gate.
8. Run the privacy check: identifiers are redacted before any external call (defense-in-depth pipeline, measured 0% leakage on the benchmark).
9. Open /evaluation (retrieval ladder + privacy benchmark), /architecture (browser pipeline + Presidio boundary), /security (lifecycle, masking, fail-closed policy, residual risks).

## I. Remaining blockers and honest limitations

No OPENAI_API_KEY, VERCEL_TOKEN, PRESIDIO_SERVICE_URL, or UPSTASH_* credentials in this environment → neural embeddings unmeasured, the Presidio service and shared rate-limit store are local-verified only, and production live inference remains unverified (deployment runs labeled offline). The in-memory fallback limits are per-instance. OCR image benchmark not executed (blocked, stated). Generation quality beyond citation validity needs human review. Bengali OCR depends on CDN language assets — offline operation is never claimed. All 19 rule mappings remain drafts (0 specialist-reviewed).

## J. Handoff for Prompt 04

Redacted-case schema (minimal findings: random case reference, category, confirmation state, rule/evidence ID, review requirement, timestamp, privacy-safe summary — NOT persisted in this phase); Supabase Auth + RLS requirements; append-only audit architecture; admin-only history separation from citizen session clear; reviewer escalation interface contract (`comparisonForAssistant` payload shape); voice-input privacy prerequisites; remaining production-security limitations (no independent audit, no penetration test, no BD privacy-law assessment).
