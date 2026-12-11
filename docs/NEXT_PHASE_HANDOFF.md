# Handoff for Prompt 06 (competition-final preparation)

**From:** Release 05 (`main`, v2.4.0) · **Date:** 2026-12-11

Release 05 closed the P0 usability blocker and the auth-cookie defect, brought measured AA contrast to the sidebar, and reconciled the evaluation artifacts (352/352, fresh provenance). What remains below is honest, prioritized, and none of it silently blocks submission — safe disabled states hold everywhere.

## 1. Owner-credential actions (highest leverage)

1. **Hosted Supabase:** set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY` in the Vercel project env → apply `supabase/migrations/0001_human_review.sql` to a staging project → run the Phase 13 checklist (callback URLs, OTP login, submit → assign → opinion → citizen outcome, admin-only audit, unauthorized denial) in separate browser contexts. The auth callback now carries cookies correctly (Release 05); verify hosted login end-to-end — that was never testable before credentials existed.
2. **Production LLM:** set provider key → `npm run test:ai:live` with a bounded budget → record model ID, latency, token usage, cost; keep offline guidance as the honest fallback.
3. **Monitoring:** Sentry/Analytics credentials if desired — privacy-safe config rules are in Prompt 05 Phase 26; no session replay on sensitive routes.

## 2. Engineering work (in priority order)

1. **Capability registry** (`lib/civic/capabilities/`): one structured source of truth (implementation/test/config/runtime/verification date/limitation) consumed by `/architecture`, `/security`, `/evaluation`, homepage and the submission package; delete the contradictory "planned vs implemented" statements this release did not touch.
2. **Database/audit closure (Phases 2–3 of Prompt 05):** versioned corrective migration restricting direct writes to workflow RPCs; reviewer-role rechecks inside privileged operations; audit hash incorporating `prev_hash` with canonical serialization + verification utility; tested retention/archival consistent with the 30-day wording.
3. **Redis atomicity (Phase 4):** re-verify against a real Upstash instance (official SDK or atomic pipeline); keep fail-closed paid inference when `RATE_LIMIT_REQUIRED=true` until verified.
4. **Source registry redesign (Phase 9):** six-stat responsive grid derived from canonical data, per-source dates (publication/update/retrieval), honest unknown-date labels; SRC-05 stays non-evidence.
5. **Fresh 200-case benchmark (Phase 19):** protocol from the previous handoff stands — new seed, per-category metrics, no blended accuracy, frozen split, developer-authored labeling honestly described.
6. **Voice (Phase 17):** either a Bengali-capable provider evaluation (WER/CER with denominators, throttled attempts reported) or restrict Bengali voice honestly; typed Bengali/Banglish must stay fully functional.

## 3. Judge-facing deliverables

- Three-minute demo script (Prompt 05 Phase 30 sequence), offline fallback verified, voice only if verified.
- `SUBMISSION.md` refresh + regenerated submission ZIP from the verified tree (exclusions per Phase 33).
- Viva prep: the seven judge-portal questions from Phase 28 answered from the capability registry once it exists.

## 4. Measured baselines that stand (do not regress)

352/352 offline suite; 11/11 API checks; 28/28 RLS (embedded); 23/23 Presidio (local); OCR name 19/20, DOB 18/20 (synthetic prints); privacy 0/71 observed leakage on fixtures; retrieval Hit@5 19/20 (BM25/hybrid); production build clean; sidebar scroll + keyboard reach + mobile drawer verified at 1366×768 / 1280×720 / 390×844; sidebar contrast ≥4.5:1 text / ≥3:1 non-text (computed from shipped tokens).

## 5. Rules that must not be violated in Prompt 06

No fabricated participants, customers, specialist review, or evaluation numbers; no hand-edited test counts; no capability claim beyond measured evidence; fail-closed stays for every unconfigured paid dependency; do not force-push; verify the canonical deployment separately from GitHub push success.
