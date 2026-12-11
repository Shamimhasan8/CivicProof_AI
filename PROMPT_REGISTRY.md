# Prompt registry

## DEV-001 — product build brief — used in development
The user-supplied master brief is preserved at docs/BUILD_BRIEF.md. The coding assistant used it to implement the current application. No separate claim of runtime prompt-engineering performance is made.

## OCR-001 — used at runtime
Tesseract eng+ben recognition is a local OCR pipeline, not an LLM prompt. Its output is parsed as untrusted data and must be corrected and confirmed.

## ASSIST-001 — deployed at runtime, v0.1 (`lib/civic/ai/generate.mjs`, SYSTEM_PROMPT)
Role: evidence-grounded assistant for Bangladesh e-Passport re-issue preparation. Inputs: the citizen question (PII-redacted, max 2,000 characters), up to four retrieved evidence passages with IDs and clause references, and the deterministic engine status. Hard rules enforced by the prompt and by post-hoc validation:

1. Answer only from the provided evidence; every factual claim cites evidence IDs.
2. If evidence is missing, say what is missing instead of guessing.
3. Never approve/reject applications, determine citizenship or eligibility, authenticate documents, or allege wrongdoing.
4. Low confidence plus up to three clarification questions when uncertain.
5. Reply in the query's own language (bn/en/banglish/mixed); under 180 words.
6. Fixed JSON output shape, validated by Zod after robust extraction; one retry on malformed output, then a labeled deterministic fallback.

Claims are then checked against the retrieved context: fabricated citations are excluded, ungrounded claims flagged, negation mismatches caught, and any model answer contradicting a deterministic engine abstention is discarded.

## LLM-EXTRACT-001 — draft, not deployed
Role: structured document extraction assistant. Inputs: synthetic document text only. Output JSON: {name, date_of_birth, document_type, uncertain_fields}. Extract verbatim values; never infer missing identity facts. Superseded for runtime by deterministic extraction + human confirmation; kept for a future reviewed deployment.

## LETTER-001 — used deterministic template, v0.2
Inputs: fictional name, application reference, reported request, selected source IDs, language. `makeLetter` interpolates only supplied fields, selected public references, and up to four verbatim registry evidence passages per source (clause reference + truncated quote, registry-verified). It adds a draft/non-submission statement. The user edits the result. This is not LLM inference.

## Context and cost
At most four retrieved passages per answer (eight for compound probes). Compound queries are answered deterministically per sub-question with NO model call. Embeddings: labeled local fallback (no provider available); one embedder per index for documents and queries; neural embeddings only when credentials exist and are tested compatible. Rate limits: 10 per session, 20 per IP, and a daily budget that caps BOTH requests and counted model calls (retries included); per-instance windows unless a shared store (Upstash Redis REST, hashed keys) is configured. The outbound prompt passes a defense-in-depth guard (browser minimization → JS recognizers → Presidio when configured → placeholder anonymization → final validation → fail-closed policy) measured at 0% outbound leakage on the 100-case fictional privacy benchmark. GET registry uses 300-second public cache metadata; assistant responses are no-store. Token usage and cost are not measured and not claimed. The mandatory suite (tests/evaluate.mjs + tests/suites/) is strictly deterministic and offline; live verification is the opt-in `npm run test:ai:live` (3-call budget, honest SKIP when unconfigured).

## Prompt 04 additions (bound context)
- Human-review workflow: supabase/migrations/0001_human_review.sql (8 tables, RLS deny-by-default, SECURITY DEFINER workflow functions with pinned search_path: submit_case, assign_reviewer, start_review, record_opinion, transition_case); application mirror in lib/supabase/authorization.mjs; API routes /api/cases, /api/review, /api/admin (strict allowlists, origin checks, no-store, 400/401/403/409/413/429/503 semantics); pages /login (email OTP, shouldCreateUser=false), /auth/callback, /account, /admin(+cases/audit/reviewers), /review. Middleware refreshes sessions but is never the only boundary.
- Browser persistence is a versioned allowlist (civicproof-v2: context + document flags only); legacy keys removed on load.
- Voice: POST /api/transcribe (1.5MB bound, signature validation, per-IP window + separate transcription budget, providers openai|zai, honest 503); UI consent gate, 30s cap, editable transcript; tracks always stopped.
- Rate limiting: validated Upstash pipelines [INCR, EXPIRE NX]; budgets separated (requests/llm/embedding/transcription); RATE_LIMIT_HMAC_KEY; RATE_LIMIT_REQUIRED=true blocks paid providers on store failure.
- Presidio fail-closed on ANY of: missing URL, missing token, unreachable service, invalid schema, failed operation (PRESIDIO_REQUIRED=true).
- New artifacts: public/reports/{supabase-rls,ocr-evaluation,voice-evaluation}.json; OCR fixtures via scripts/gen-ocr-fixtures.py (template-split); benchmarks: test:rls, test:ocr, test:voice.
