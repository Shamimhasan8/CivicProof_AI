# CivicProof AI — Final Capability Matrix (generated from lib/civic/capabilities/registry.mjs)

**Generated:** 2026-12-11 · 13 capabilities · implemented 12 · planned 1 · runtime-verified 9 · local-only 2 · not-configured 2

Rule: implementation, local tests, deployment configuration and runtime verification are SEPARATE facts. No global "implemented" badge exists. Consumers render from the registry; the machine-readable copy is public/reports/capability-matrix.json.

| Capability | Implementation | Runtime | Verified | Key limitations |
| --- | --- | --- | --- | --- |
| Three-valued deterministic comparison and conditional rules | implemented | runtime-verified | 2026-12-11 production build (browser-local execution; 358/358 offline suite) | 19 rule mappings are DRAFT — none specialist-reviewed; No government circular ingestion automation |
| Browser-local OCR (Tesseract.js) + PDF.js extraction | implemented | runtime-verified | 2026-12-11 local benchmark on synthetic fixtures (name 19/20, DOB 18/20, ~294 ms avg) | Classification weak (12/20) on synthetic images; Rotation and cropped documents degrade |
| Multilingual BM25 keyword retrieval | implemented | runtime-verified | 2026-12-11 local held-out benchmark (Hit@5 19/20; MRR 0.950) | 20-query held-out set only; Keyword overlap cannot prove full support for compound requests |
| Hybrid retrieval: BM25 + hashed-vector fallback + RRF + rerank | implemented | runtime-verified | 2026-12-11 local held-out benchmark (Hit@5 19/20 — parity with BM25, not superiority) | Hashed vectors are NOT neural embeddings; Hybrid has NOT beaten BM25 on the small benchmark |
| Neural multilingual embeddings | planned | not-configured | —  | Not implemented as a live capability; never claimed; Would require an authorized provider and a measured benefit over BM25 |
| Server-side gated LLM generation (provider abstraction) | implemented | runtime-verified | 2026-12-11 sandbox zai SDK live smoke test on glm-4-plus (npm run test:ai:live, bounded) | The model never authors the visible answer; Live inference availability depends on runtime credentials |
| Defense-in-depth outbound privacy guard (JS recognizers) | implemented | runtime-verified | 2026-12-11 local 100-case privacy benchmark (0/71 observed leakage with combined layers) | Benchmark covers fictional Bangladeshi formats only; Absence of detected PII never proves input is anonymous |
| Microsoft Presidio Python service (Bangladesh recognizers) | implemented | local-verification-only | 2026-12-11 local pytest 23/23 (service runs on its own host; cannot run on the Vercel runtime) | NOT deployed publicly — the app honestly reports it unavailable; JS recognizers remain the production boundary |
| Supabase authentication + PostgreSQL human-review workflow | implemented | local-verification-only | 2026-12-11 embedded PostgreSQL 16 via pgserver + Supabase auth shim (38/38 RLS + workflow matrix) | Hosted Supabase is NOT configured — no hosted login or persistence exists in production; Local tests use an auth shim, not the hosted platform |
| Voice recording + server-side transcription | implemented | runtime-verified | 2026-12-11 30-utterance synthesized benchmark (English 7/10 WER 3.6%) | Bengali WER 133.7% and Banglish WER 112.4% — the sandbox provider is NOT Bengali-capable (measured); Audio leaves the browser before redaction (disclosed) |
| Shared rate limiting and call budgets (Upstash Redis REST) | implemented | not-configured | —  | No real Upstash credentials exist — real-store concurrency is UNVERIFIED (transport tests are seams, not service verification); Without the store, windows are per-instance only |
| Bilingual clarification letters + export + session clearing | implemented | runtime-verified | 2026-12-11 production build browser verification (letters, export, clearing) | Never submitted automatically to any office |
| Versioned official-source evidence registry | implemented | runtime-verified | 2026-12-11 registry integrity regression (12 sources, 28 clause chunks, corpus hash) | 0 specialist-reviewed records; 1 discovery-only source (SRC-05) is not evidence |

This matrix is the ceiling for every submission claim.
