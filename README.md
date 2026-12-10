# CivicProof AI

Citizen Service Evidence & Accountability Platform · Team AGI

**Independent Bangladesh e-Passport re-issue preparation demo. Synthetic documents only.**

## Run

Use Node 22.x. Install the locked dependencies with `npm ci`, then `npm run dev`. `npm run build` and `npm start` use native Next.js. Vercel configuration is in `vercel.json`; see DEPLOYMENT.md. The original Sites build is preserved separately as `npm run build:sites` and requires its original manifest.

- `npm test` — 247 synthetic benchmark, registry-invariant, three-valued-logic, language, retrieval, semantic, hybrid, compound, AI and letter cases (the original 60 are preserved unchanged) plus safety/provenance regressions; creates `public/reports/evaluation.json`.
- `npm run typecheck` — TypeScript validation.
- `npm run test:production` — verify the built Next.js server, all 15 routes (12 citizen views including `/assistant` + the 3-page Judge Evidence Portal), genuine 404s for unknown routes, static artifacts, and both APIs. Run after `npm run build`.
- `npm run build` — runs the deterministic test suite, then the native Next.js production build for Vercel; the served evaluation report is always generated from the exact deploying tree, and a failing test blocks the build.

## Working features

Bangla-first interface with English toggle; 15 views, including a multilingual **AI assistant** (`/assistant`), a Judge Evidence Portal (`/evaluation`, `/architecture`, `/security`) and a one-click guided demonstration; watermarked PNG/TXT samples; local image OCR using Tesseract.js eng+ben; PDF.js text extraction with first-page OCR fallback; editable field confirmation; conservative name and ISO-date comparison; three-valued conditional logic with explicit UNKNOWN; **hybrid evidence retrieval** (BM25 + labeled semantic fallback + RRF fusion + reranking + optional MMR) over a Zod-validated registry of 12 sources and 28 hashed clause-level evidence chunks with archived document snapshots; Bengali/English/Banglish/mixed normalization with a clitic-tolerant alias dictionary; multilingual intent detection and compound-query decomposition; **server-side gated generation** with structured output, claim/citation validation, deterministic-engine authority, pre-inference PII redaction, and rate limits; citizen-reported timeline with text evidence; evidence-linked editable Bangla/English clarification templates; export and explicit session clearing; live documentation.

Live model inference runs when a provider is configured (OpenAI-compatible endpoint, or the sandbox zai SDK — verified live on glm-4-plus in the sandbox build). Without credentials the assistant stays in a clearly labeled offline mode that quotes retrieved evidence directly; no mock is ever presented as runtime AI. No embedding provider is available in this environment, so semantic search uses an honestly labeled deterministic fallback. No government integration, legal-rule reviewer, or production case database is configured. OCR requires external CDN access. The source registry honestly distinguishes indexed passages, direct retrievals, and environment-blocked URLs.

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
