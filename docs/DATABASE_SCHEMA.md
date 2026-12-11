# Database schema (Supabase PostgreSQL)

Migration: `supabase/migrations/0001_human_review.sql` — applied to Supabase PostgreSQL with Supabase Auth (`auth.users`, `auth.uid()`). **Deployment status: NOT applied to any hosted database** (no Supabase credentials exist in this project's environments). It IS verified locally against real PostgreSQL 16 (embedded instance) with 28/28 RLS and workflow tests — including deny-by-default policies, transactional submission, append-only audit, and role-revocation effects. Run those tests: `pip install pgserver "psycopg[binary]" && npm run test:rls`.

## Tables

| Table | Purpose | Key columns |
| --- | --- | --- |
| `profiles` | Application profile per auth user (auto-created by definer trigger; email copied from the auth account) | user_id PK → auth.users, preferred_language ('bn'/'en'), email, active |
| `role_assignments` | Trusted roles (citizen/reviewer/admin). NEVER self-assignable: no INSERT/UPDATE policy exists for authenticated users; provisioning is a privileged operation. | user_id, role (check), assigned_by, revoked_at; unique (user_id, role) |
| `cases` | Minimal redacted synthetic review case. `synthetic` has a CHECK constraint forcing TRUE — the database refuses real-document cases. Status machine enforced by `transition_case()`. | id, public_reference (server-generated `CP-XXXXXXXX`), owner_id, service, jurisdiction, case_status, retention_until (30 days default), idempotency_key UNIQUE |
| `case_findings` | Structured allowlisted findings — no identity values possible (safe_summary ≤ 280 chars, typed + state-checked) | case_id, finding_type, comparison_status, confirmed, rule_id, evidence_id, evidence_version, review_required, safe_summary |
| `review_requests` | Reviewer assignment and workflow | case_id, assigned_reviewer_id, review_reason (enum), priority, status, requested_at, assigned_at |
| `review_opinions` | APPEND-ONLY reviewer opinions; corrections create new rows via `supersedes_opinion_id` | case_id, reviewer_id, review_outcome (5 constrained outcomes), opinion_text (1–2000), evidence_refs jsonb, limitations, supersedes_opinion_id |
| `audit_events` | APPEND-ONLY administrative history with a tamper-evident hash chain (`prev_hash`/`event_hash`, sha256 over canonical serialization, ordered by `seq` identity) | case_id, event_type (11 enum values), actor_id, actor_role, occurred_at, event_metadata jsonb, related_record_id |
| `consent_events` | Traceable consent for sharing a redacted case (per data category, withdrawable) | case_id, owner_id, consent_version, data_categories jsonb, withdrawn_at |

## Trusted workflow functions (SECURITY DEFINER, pinned `search_path`, fully qualified objects, execute granted to `authenticated` only)

- `submit_case(service, reason, findings, evidence_ids, consent_version, idempotency_key)` — ONE transaction: case + findings + consent + 3 audit events, or nothing. Validates every enum/shape inside the database.
- `assign_reviewer(case, reviewer, priority)` — admin only; verifies an ACTIVE reviewer role exists; records REVIEWER_ASSIGNED.
- `start_review(case)` — the assigned reviewer only; REQUESTED→STARTED, case→IN_REVIEW, REVIEW_STARTED.
- `record_opinion(case, outcome, opinion, evidence, limitations, supersedes)` — assigned reviewer of a STARTED review only; constrained outcomes; OPINION_ADDED / OPINION_CORRECTED; case→REVIEWED or NEEDS_MORE_INFORMATION.
- `transition_case(case, new_status)` — actor-scoped state machine (see docs/HUMAN_REVIEW_WORKFLOW.md); no owner status updates exist.

## Integrity properties

Foreign keys on every relationship; unique idempotency keys (duplicate submissions rejected); strict enums via CHECK constraints; timestamps and actor identities set on the trusted boundary; role helpers (`is_admin`, `is_reviewer`, `is_case_assigned_reviewer`) are SECURITY DEFINER to break RLS recursion; the hash chain is tamper-evident against the application layer and NOT immutable against a privileged database owner (documented trust model; no blockchain claim).
