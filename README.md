# CivicProof AI

Citizen Service Evidence & Accountability Platform · Team AGI

**Independent Bangladesh e-Passport re-issue preparation demo. Synthetic documents only.**

## Run

Use Node 22.x. Install the locked dependencies with `npm ci`, then `npm run dev`. `npm run build` and `npm start` use native Next.js. Vercel configuration is in `vercel.json`; see DEPLOYMENT.md. The original Sites build is preserved separately as `npm run build:sites` and requires its original manifest.

- `npm test` — 322 deterministic cases (60 historical + 262 across 12 suites: registry, logic, language, retrieval, semantic, hybrid, compound, AI, adversarial, letters, documents, privacy guard); the build-path suite is strictly offline-compatible.
- `npm run typecheck` — TypeScript validation.
- `npm run test:ai:live` — opt-in live-provider verification (bounded to 3 model calls; honest SKIP when unconfigured).
- `npm run test:privacy` — the measured 100-case privacy benchmark (regex → Presidio → defense-in-depth).
- `python -m pytest services/privacy/tests` — Presidio Bangladesh recognizers + service (23 cases).
- `npm run test:production` — verify the built Next.js server, all 15 routes (12 citizen views including `/assistant` + the 3-page Judge Evidence Portal), genuine 404s for unknown routes, static artifacts, and both APIs. Run after `npm run build`.
- `npm run build` — runs the deterministic test suite, then the native Next.js production build for Vercel; the served evaluation report is always generated from the exact deploying tree, and a failing test blocks the build.

## Working features

Bangla-first interface with English toggle; 15 views, including a multilingual **AI assistant** (`/assistant`), a Judge Evidence Portal (`/evaluation`, `/architecture`, `/security`) and a one-click guided demonstration; watermarked PNG/JPG/PDF/TXT samples; browser-local **document intelligence** (magic-byte file validation, measured quality pre-checks, shared-worker OCR lifecycle with cancellation, per-page PDF field-coverage analysis in Bengali or English, scanned-PDF OCR, five extraction-provenance labels, multilingual structured extraction with word-level confidence, document classification with slot-mismatch reporting, six-state cross-document comparison, masked document numbers with session-local reveal); conservative comparison with three-valued conditional logic (explicit UNKNOWN); **hybrid evidence retrieval** (BM25 + labeled semantic fallback + RRF fusion + reranking + optional MMR) over a Zod-validated registry of 12 sources and 28 hashed clause-level evidence chunks; Bengali/English/Banglish/mixed normalization; multilingual intent detection; compound queries answered per sub-question without model calls; **gated generation** where the model never authors the visible answer — validated claims + verbatim evidence are composed deterministically, engine abstentions override any model confidence, and finding status (SUPPORTED/NEEDS_REVIEW/ABSTAIN) is computed by application logic; **defense-in-depth privacy** (browser minimization → JS recognizers → Presidio when configured → placeholder anonymization → outbound validation → fail-closed policy), measured at 0% outbound leakage on the 100-case benchmark; model-call budgeting with optional shared-store windows; citizen-reported timeline; evidence-linked bilingual clarification letters; export and explicit session clearing; live documentation.

Live model inference runs when a provider is configured (OpenAI-compatible endpoint, or the sandbox zai SDK — verified live on glm-4-plus via the opt-in live-test command). Without credentials the assistant stays in a clearly labeled offline mode that quotes retrieved evidence directly; no mock is ever presented as runtime AI, and the mandatory build suite never calls a provider. No embedding provider is available, so semantic search uses an honestly labeled deterministic fallback and the neural path stays disabled. The Presidio privacy service (services/privacy) is implemented, tested, and verified locally — it cannot run on the Vercel runtime and the app reports its status honestly. No government integration, legal-rule reviewer, or production case database is configured. OCR requires external CDN access. The source registry honestly distinguishes indexed passages, direct retrievals, and environment-blocked URLs.

## Three reproducible demos

1. Overview → Try a guided example → Confirm & compare. Name differs by one letter, DOB agrees. Inspect original and normalized values, then save to timeline.
2. Assistant → “amar passport hariye geche, NID er nam mile na” (or the Bangla/English chips) → Ask with evidence. Inspect the retrieved evidence, validated claims, engine status, and mode badge; then try “A bank statement” to see the abstention gate.
3. Requirements → Passport lost or stolen. R13 becomes applicable; mark the fictional GD ready. The previous-original-passport path becomes non-applicable, and unstated conditions stay UNKNOWN — never silently false.

## Architecture

Next.js 16 + React 19 + TypeScript. The standard Vercel deployment hosts the UI and `/api/evidence`; the original Vinext / Cloudflare build remains an optional separate target. A shared deterministic engine runs comparisons and conditional evaluation. The backend handles request retrieval without persistence. Case state uses sessionStorage; only UI language uses localStorage. Browser restore may preserve sessionStorage. Explicit deletion clears the case state.

## Data & evidence

See DATA_PROVENANCE.md, RESPONSIBLE_AI.md, SECURITY.md, and EVALUATION.md. All rule mappings await specialist review. No result grants legal eligibility. See `/docs` for implementation statuses. Proposed schema in `migrations/001_proposed_schema.sql` is not applied to a production database.

## Deployment

Canonical production deployment: https://civic-ten-nu.vercel.app/ (native Next.js on Vercel). The GitHub repository https://github.com/Shamimhasan8/CivicProof_AI is the single source of truth; the application footer publishes non-sensitive release metadata (application version and deploying commit) so every deployment is traceable to an exact repository version. The original ChatGPT Sites deployment (https://civicproof-ai-agi.adilshamim80.chatgpt.site/) is preserved as a non-canonical alternative and is not modified by this repository. See DEPLOYMENT.md. Runtime secrets are neither required nor configured.

## Competition files

SUBMISSION.md, VIDEO_SCRIPT.md, DESIGN_SYSTEM.md, screenshots, test fixtures and JSON results. The downloadable submission ZIP includes the source and these documents. No YouTube or Figma publication has been fabricated.
