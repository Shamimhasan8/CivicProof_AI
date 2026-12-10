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
At most four retrieved passages per answer (eight for compound probes). Embeddings: labeled local fallback (no provider available); neural embeddings only when credentials exist, never mixed dimensions. Rate limits: 10 per session, 20 per IP, and a 500-request daily budget (per-instance in-memory windows with hashed keys; no durable store, by privacy design). GET registry uses 300-second public cache metadata; assistant responses are no-store. Token usage and cost are not measured and not claimed. Regressions live in tests/evaluate.mjs and the suite files under tests/suites/.
