# Handoff for Prompt 05 (final competition preparation)

**From:** Release 04 (`feature/civicproof-v2-human-review` → `main`) · **Date:** 2026-12-11

## 1. Independent 200-case full-system benchmark protocol

- Sample 200 NEW fictional cases from a seed distinct from every existing fixture (never reuse tests/fixtures/*).
- Coverage: 25% document-comparison only, 25% assistant questions (bn/en/banglish/mixed), 20% compound/uncertain/gated, 15% adversarial (injection, identifier echo, fabricated citations), 15% privacy (identifier-laden inputs).
- Measure per category; report passed/failed/skipped/blocked separately — never a blended accuracy percentage (Phase 20 rule).
- Baselines to beat (all in public/reports/): retrieval test hit@5 19/20; privacy leak 0/71 (defense-in-depth); OCR name 19/20 / DOB 18/20 (synthesized prints); deterministic suite 352/352.

## 2. Ten-person usability study protocol (to run with real, consented participants)

- Recruit 10 participants (5 Bengali-primary, 5 English/mixed), consent form first, fictional documents only.
- Tasks: upload → confirm → compare → ask (typed + voice) → uncertainty inspection → review request → consent. Record task completion, errors, time-on-task, and System Usability Scale.
- Privacy: no identity documents, no audio retention, no PII in notes; store anonymized scores only.
- Do NOT fabricate participant feedback — an unexecuted study is reported as unexecuted.

## 3. k6 staging load test plan

- Target: the Vercel deployment with Supabase configured on a staging project (NOT production data).
- Scenarios: 20 virtual users / 5 min on / and /assistant (offline mode), 5 VU / 2 min on /api/evidence, 2 VU reviewer-workflow login+queue. Assert p95 latency and zero 5xx; measure rate-limit windows engaging (429 + Retry-After observed).

## 4. Monitoring inventory (Phase 23 baseline already safe-by-design)

Route latency, HTTP status, provider availability, safe error categories, review queue counts, OCR duration, transcription duration, rate-limit events — all already privacy-safe (no raw values anywhere). Sentry/Vercel analytics NOT configured: do not claim it; configure with `beforeSend` scrubbing and no session replay on sensitive routes.

## 5. Performance baselines (current, measured)

Build ~3–10 s; deterministic suite < 60 s; OCR ~294 ms/image (tesseract.js, sandbox CPU); ASR ~460 ms/clip (sandbox); Upstash window ~2 ms (transport double); per-instance rate checks ~0.02 ms. Production latency: unmeasured (no load test yet).

## 6. Cost ledger (actual)

Paid spend: **0** across all phases (no OPENAI/Upstash/Supabase paid tiers ever configured). Free sandbox usage: zai chat + TTS + ASR (rate-limited — handle 429s with backoff as the benchmarks do).

## 7. Specialist-review gaps

19/19 rule mappings remain DRAFT (0 specialist-reviewed). No reviewer may mark a rule specialist-verified through the app (schema + functions forbid it). A real evidence-review board process must be established before any such claim.

## 8. Final judge demonstration requirements

- Provision ONE demo citizen + ONE reviewer + ONE admin account on a real Supabase project (email OTP, shouldCreateUser=false).
- Rehearse the 13-step flow (RELEASE_04_REPORT §I) end-to-end under 3 minutes; verify the /evaluation page loads all four machine-generated benchmark artifacts (evaluation, privacy, OCR, voice, RLS).
- Keep the honest-disabled fallbacks in place for judges without accounts: the static workflow walkthrough must stay clearly labeled "Illustrative reviewer workflow — not live administrative data."
