# Human review workflow

**Core principle (accountable AI):** when the system is uncertain, a human reviews the relevant evidence, records an opinion, and produces an inspectable decision trail. The AI never makes an official government decision. Reviewer opinions are internal preparation recommendations — never government approval, never specialist verification of a rule.

## State machine (mirrored in `transition_case()` SQL + `lib/supabase/authorization.mjs`)

```
SUBMITTED ──reviewer──▶ IN_REVIEW ──record_opinion──▶ REVIEWED ──admin──▶ CLOSED ──admin──▶ ARCHIVED
    │                      │                            ▲
    ├─owner/admin─▶ WITHDRAWN ──admin──▶ ARCHIVED       │ correction (new opinion)
    ├─admin─▶ NEEDS_MORE_INFORMATION ──reviewer─▶ IN_REVIEW
    └─admin─▶ CLOSED
```

- Only the assigned reviewer opens a review; owners may withdraw only a SUBMITTED case; archiving is admin-only; terminal states never reopen.
- No state named PASSPORT_APPROVED / GOVERNMENT_APPROVED exists anywhere.
- An AI confidence score never determines legal correctness or approval.

## Escalation reasons (constrained enum)

DOCUMENT_DISCREPANCY · MISSING_CONFIRMATION · AMBIGUOUS_CONTEXT · INSUFFICIENT_EVIDENCE · CONFLICTING_SOURCE · PENDING_SPECIALIST_REVIEW · UNSUPPORTED_REQUIREMENT · LOW_QUALITY_EXTRACTION

## Reviewer outcomes (constrained enum)

MORE_INFORMATION_REQUIRED · SOURCE_CLARIFICATION_RECOMMENDED · DOCUMENT_CORRECTION_REVIEW_RECOMMENDED · INSUFFICIENT_EVIDENCE · PREPARATION_GUIDANCE_REVIEWED

## Submission contract (Phase 7)

The citizen sees, BEFORE submitting: why review is recommended, an exact redacted preview, the purpose, the 30-day retention policy, and a synthetic-demonstration notice — then gives explicit consent. Nothing is ever uploaded automatically because the AI is uncertain. The payload is a strict allowlist (service, synthetic=true, typed findings with constrained statuses, review reason, registry-validated evidence IDs, consent version, idempotency key); unknown fields, raw identifiers, full document numbers, OCR text and free-text notes are rejected flat. Case references are generated server-side (`CP-XXXXXXXX`).

## Transactional consistency

`submit_case` creates case + findings + consent + audit events in ONE transaction (a failed shape leaves zero rows — RLS-27). `record_opinion` writes the opinion + audit event together and moves the case status atomically. Duplicate submissions are rejected by the idempotency-key constraint; concurrent reviews cannot corrupt state because every transition runs inside a validated function.

## Append-only history

Audit events (CASE_SUBMITTED, CONSENT_RECORDED, FINDING_CREATED, REVIEW_REQUESTED, REVIEWER_ASSIGNED, REVIEW_STARTED, OPINION_ADDED, MORE_INFORMATION_REQUESTED, OPINION_CORRECTED, CASE_CLOSED, CASE_ARCHIVED) carry trusted actor identity/role, trusted timestamps, safe metadata, and a tamper-evident sha256 chain ordered by `seq`. NO update or delete policy exists for anyone (verified even for admin: RLS-19). Corrections reference the original record via `supersedes_opinion_id` — history is never rewritten. The chain detects application-layer tampering; it is not immutable against a privileged database owner and no blockchain-level security is claimed.

## Three distinct deletion semantics (never conflated)

1. **Citizen clears temporary browser data** — local session only; administrative records are untouched (verified: browser-clear deletes nothing server-side).
2. **Admin archives a case** — workflow action, audit-evented, retention-aware.
3. **Privileged maintenance retention/lawful deletion** — outside the application; no public deletion button exists.

## Citizen-visible boundary

The owner sees their case reference and status, and the permitted final outcome ONLY after the case reaches REVIEWED/CLOSED (RLS-17). The owner never sees internal review discussions before that point, and opinions are always labeled as preparation recommendations.
