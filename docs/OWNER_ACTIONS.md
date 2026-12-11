# CivicProof AI — Exact Owner Actions to Activate Verified Production (Phase 15.10)

All optional integrations stay safely disabled until these run. Never commit secrets; configure in the Vercel project env.

1. **Hosted Supabase (auth + review workflow)** — create staging project → SQL editor: run `supabase/migrations/0001_human_review.sql` then `supabase/migrations/0002_security_closure.sql` → set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` → provision synthetic citizen/reviewer/admin accounts → add `{site_origin}/auth/callback` to redirect URLs → verify login, submit→assign→opinion→citizen outcome in separate browser contexts → then run the Phase-4 checklist in docs/HUMAN_REVIEW_WORKFLOW.md.
2. **Production LLM** — choose provider → set `AI_PROVIDER`, provider key, `AI_CHAT_MODEL` → run `npm run test:ai:live` (bounded) → record model ID, latency, usage, cost into the capability registry's verifiedAt/verifiedEnv fields.
3. **Upstash Redis shared limits** — create database → set `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RATE_LIMIT_HMAC_KEY`, optionally `RATE_LIMIT_REQUIRED=true` for paid providers → verify two instances share one budget.
4. **Hosted Presidio (optional)** — deploy `services/privacy` with HTTPS + bearer token → set `PRESIDIO_SERVICE_URL`, `PRESIDIO_SERVICE_TOKEN`, optionally `PRESIDIO_REQUIRED=true`.
5. **Voice provider (only if Bengali-capable)** — contract provider → run `npm run test:voice` with denominators → if WER acceptable, enable; otherwise keep `AI_TRANSCRIPTION_ENABLED=false`.
6. **Monitoring (optional)** — Sentry/Vercel Analytics with no session replay, no request bodies, sensitive routes excluded.
7. **Usability study** — run docs/USABILITY_STUDY_KIT.md with ten consenting participants; record honestly.
8. **Load testing** — authorized staging only; bounded k6 scenarios (20 VU public, 5 VU evidence, 2 VU reviewer); report p50/p95/p99.
9. **Competition fields** — the TEAM must confirm: track, eligibility, deadline, required fields, video spec, judging rubric, AI-disclosure policy from the official dashboard (inaccessible to this execution). Nothing was submitted on the team's behalf.
