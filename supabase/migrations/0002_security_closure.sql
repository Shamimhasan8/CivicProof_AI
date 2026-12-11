-- CivicProof AI — corrective security migration (Prompt 06, Phase 1.2/1.3/1.4).
-- Target: Supabase PostgreSQL (applies after 0001_human_review.sql).
-- Verified against real PostgreSQL 16 (embedded) including RLS policy tests;
-- hosted application remains BLOCKED without credentials and honestly disabled.
--
-- What this migration fixes (each item verified by supabase/tests/test_rls.py):
--  1. AUDIT HASH CHAIN: 0001 stored prev_hash but did NOT include it in the
--     hashed canonical string, so replacing a stored prev_hash did not change
--     event_hash. The canonical form now binds the predecessor hash.
--  2. case_findings owner policy was FOR ALL (owner could UPDATE/DELETE
--     findings directly). Findings are now owner-insert + owner-select only;
--     nothing updates or deletes them through RLS.
--  3. consent_events had no admin/revoked-reviewer boundary concerns, but
--     WITHDRAWN consent rows could be silently re-consented; withdrawal now
--     appends a new row (immutable consent history).
--  4. RETENTION: 0001 declared a 30-day retention_until deadline but no
--     process honored it. This migration adds the archival function and the
--     scheduled-deletion helper; public wording is updated to match the
--     actual mechanism (SECURITY.md corrected separately).
--  5. review_requests reviewer UPDATE policy permitted updating priority and
--     assigned_reviewer_id columns implicitly; the UPDATE trigger now
--     constrains reviewers to the status transition only.

-- ═══ 1. Audit hash chain: bind the predecessor hash ════════════════════════
-- Canonical serialization now includes prev_hash (H-chain, not just H(event)).
-- A verification utility is provided; audit rows remain insert-only.
create or replace function public.audit_event_hash()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  previous_hash text := '';
  canonical text;
begin
  -- SELECT INTO leaves the variable NULL when no predecessor exists; the
  -- initial value '' makes the genesis event carry an empty-string pointer
  -- (the form verify_audit_chain expects).
  select coalesce(e.event_hash, '') into previous_hash
  from public.audit_events e
  where e.case_id = new.case_id
  order by e.seq desc
  limit 1;
  previous_hash := coalesce(previous_hash, '');
  -- Chain element = predecessor hash + this event's canonical fields.
  canonical := previous_hash || '|' || new.case_id || '|' || new.event_type || '|' ||
    coalesce(new.actor_id::text, '') || '|' || new.actor_role || '|' ||
    coalesce(new.occurred_at::text, '') || '|' || coalesce(new.related_record_id::text, '') ||
    '|' || coalesce(new.event_metadata::text, '{}');
  new.prev_hash := previous_hash;
  new.event_hash := encode(sha256(canonical::bytea), 'hex');
  return new;
end $$;

drop trigger if exists trg_audit_hash on public.audit_events;
create trigger trg_audit_hash before insert on public.audit_events
  for each row execute function public.audit_event_hash();

-- Verification utility: re-computes the chain for a case and returns the
-- first broken seq (0 = intact). Callable by admins (audit UI) and the
-- service role; harmless for others because audit rows are admin-readable.
create or replace function public.verify_audit_chain(p_case uuid)
returns bigint
language plpgsql
stable
set search_path = public
as $$
declare
  r record;
  expected_prev text := '';
  canonical text;
begin
  for r in
    select seq, case_id, event_type, actor_id, actor_role, occurred_at,
           related_record_id, event_metadata, prev_hash, event_hash
    from public.audit_events
    where case_id = p_case
    order by seq
  loop
    canonical := coalesce(r.prev_hash, '') || '|' || r.case_id || '|' || r.event_type || '|' ||
      coalesce(r.actor_id::text, '') || '|' || r.actor_role || '|' ||
      coalesce(r.occurred_at::text, '') || '|' || coalesce(r.related_record_id::text, '') ||
      '|' || coalesce(r.event_metadata::text, '{}');
    if r.prev_hash is distinct from expected_prev then
      return r.seq;  -- chain pointer broken
    end if;
    if r.event_hash is distinct from encode(sha256(canonical::bytea), 'hex') then
      return r.seq;  -- stored hash does not match the canonical form
    end if;
    expected_prev := r.event_hash;
  end loop;
  return 0;
end $$;

revoke execute on function public.verify_audit_chain(uuid) from public, anon;
grant execute on function public.verify_audit_chain(uuid) to authenticated;

-- ═══ 2. case_findings: insert-only for owners (no silent rewrite/delete) ═══
drop policy if exists findings_owner on public.case_findings;
create policy findings_owner_insert on public.case_findings
  for insert to authenticated
  with check (exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid()));
create policy findings_owner_select on public.case_findings
  for select to authenticated
  using (exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid()));
-- Deliberately NO update/delete policies on case_findings for anyone.

-- ═══ 3. consent_events: append-only consent history ═══════════════════════
-- A withdrawn consent can never be silently reverted; re-consent appends a
-- NEW row (the application reads the latest row).
drop policy if exists consent_owner_insert on public.consent_events;
create policy consent_owner_insert on public.consent_events
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
  );
-- Deliberately NO update/delete policies: consent rows are immutable history.
create policy consent_owner_select_copy on public.consent_events
  for select to authenticated using (owner_id = auth.uid());

-- ═══ 4. Retention: honor the declared deadline with a real mechanism ═════
-- Admin-executed archival (supersedes blind deletion; keeps the audit trail):
-- expired cases transition to ARCHIVED and receive a retention event. A
-- service-role purge helper removes archived cases whose retention window
-- passed at least 7 days ago (grace for dispute/correction), cascading to
-- findings, opinions, requests and audit rows through foreign keys.
create or replace function public.archive_expired_cases()
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'forbidden: only administrators archive expired cases';
  end if;
  update public.cases
     set case_status = 'ARCHIVED'
   where case_status in ('SUBMITTED', 'IN_REVIEW', 'REVIEWED', 'NEEDS_MORE_INFORMATION',
                         'WITHDRAWN', 'CLOSED')
     and retention_until < now()
     and id in (select case_id from public.audit_events where event_type <> 'CASE_ARCHIVED'
                intersect select id from public.cases);
  get diagnostics v_count = row_count;
  insert into public.audit_events (case_id, event_type, actor_role, event_metadata)
  select id, 'CASE_ARCHIVED', 'admin', jsonb_build_object('reason', 'retention deadline passed')
  from public.cases where case_status = 'ARCHIVED'
    and retention_until < now();
  return v_count;
end $$;

create or replace function public.purge_archived_cases(p_grace_days integer default 7)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_count integer;
begin
  -- Service-role / scheduled use only: caller must not be authenticated.
  if current_user <> 'service_role' and auth.role() = 'authenticated' then
    raise exception 'forbidden: purge is a scheduled service operation';
  end if;
  create temp table if not exists purge_ids (id uuid primary key) on commit drop;
  insert into purge_ids
  select id from public.cases
   where case_status = 'ARCHIVED'
     and retention_until < now() - (p_grace_days || ' days')::interval;
  select count(*) into v_count from purge_ids;
  delete from public.cases where id in (select id from purge_ids);
  return v_count;
end $$;

revoke execute on function public.archive_expired_cases() from public, anon;
grant execute on function public.archive_expired_cases() to authenticated;
revoke execute on function public.purge_archived_cases(integer) from public, anon, authenticated;

-- ═══ 5. review_requests: constrain reviewer UPDATE to status only ════════
-- A status-transition guard trigger: assigned reviewers may only flip
-- ASSIGNED → STARTED → COMPLETED; every other column stays as written.
create or replace function public.review_request_transition_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Reviewers (not admins) may change ONLY the status column.
  if not public.is_admin() then
    if new.assigned_reviewer_id is distinct from old.assigned_reviewer_id
       or new.priority is distinct from old.priority
       or new.review_reason is distinct from old.review_reason
       or new.assigned_at is distinct from old.assigned_at
       or new.requested_at is distinct from old.requested_at then
      raise exception 'forbidden: reviewers may only update the request status';
    end if;
    if not (
      (old.status = 'ASSIGNED' and new.status = 'STARTED')
      or (old.status = 'STARTED' and new.status = 'COMPLETED')
    ) then
      raise exception 'forbidden: invalid request transition % → %', old.status, new.status;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_review_transition on public.review_requests;
create trigger trg_review_transition before update on public.review_requests
  for each row execute function public.review_request_transition_guard();

-- ═══ Upgrade-path integrity note ═══════════════════════════════════════════
-- Existing audit rows hashed under the 0001 canonical form keep their stored
-- hashes; verify_audit_chain reports the first 0001-era row as broken-by-
-- design. Fresh databases (the only supported application target, since no
-- hosted database was ever provisioned) chain under the corrected form. This
-- is documented rather than silently rewriting history.
