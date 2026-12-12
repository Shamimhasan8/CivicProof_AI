-- CivicProof AI — corrective activation-gate migration (v2.6.1, Prompt 08 Task 5).
-- Target: Supabase PostgreSQL (applies after 0002_security_closure.sql).
-- Verified against real PostgreSQL 16 (embedded) including the new RLS tests;
-- the hosted application remains BLOCKED without credentials and honestly
-- disabled until the mandatory authorization tests pass on the real host.
--
-- MINIMAL by design: no redesign, no new tables, no column changes. It
-- closes exactly the two authorization gaps verified in the v2.6.1 review:
--
--  1. ACTIVE REVIEWER-ROLE CHECK: is_case_assigned_reviewer() verified the
--     assignment row but NOT that the reviewer's role is still active, so a
--     REVOKED reviewer with an open assignment could still SELECT review
--     opinions and INSERT audit events (the only two policies that relied
--     on the helper without an explicit is_reviewer()). The transactional
--     functions start_review() and record_opinion() checked the assignment
--     only as well — a revoked reviewer could keep driving a review.
--  2. SUSPENDED-PROFILE WRITES: profiles.active existed but no write path
--     consulted it — a suspended account could keep inserting cases,
--     findings, consent rows, review requests (RLS inserts) and could keep
--     submitting through the submit_case() definer function. Writes are now
--     gated on an ACTIVE profile; reads are unaffected.
--
-- RETENTION HONESTY (documentation only, no mechanism change):
-- archive_expired_cases() and purge_archived_cases() are CALLABLE
-- mechanisms. Nothing in this repository schedules them — no cron, no
-- trigger, no worker. "Automatic scheduled retention" is never claimed.

-- ═══ 1. The assignment helper requires an ACTIVE reviewer role ══════════
-- The assignment row alone is no longer sufficient: the assigned user must
-- still hold a non-revoked 'reviewer' role. This single change closes both
-- helper-dependent gaps (opinions_reviewer_select, audit_insert) while
-- leaving every policy that already ANDs is_reviewer() unchanged.
create or replace function public.is_case_assigned_reviewer(p_case uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
      from public.review_requests rr
     where rr.case_id = p_case
       and rr.assigned_reviewer_id = auth.uid()
       and rr.status in ('ASSIGNED', 'STARTED')
       and exists (
         select 1 from public.role_assignments ra
          where ra.user_id = rr.assigned_reviewer_id
            and ra.role = 'reviewer'
            and ra.revoked_at is null
       )
  )
$$;

-- ═══ 2. Transactional reviewer functions require an ACTIVE role ════════
create or replace function public.start_review(p_case uuid) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_reviewer() then
    raise exception 'forbidden: reviewer role is not active for this user';
  end if;
  update public.review_requests rr
     set status = 'STARTED'
   where rr.case_id = p_case
     and rr.assigned_reviewer_id = auth.uid()
     and rr.status = 'ASSIGNED'
  returning 1 into v_count;
  if v_count is null then
    raise exception 'forbidden: no assigned review request to start for this user';
  end if;
  update public.cases set case_status = 'IN_REVIEW'
   where id = p_case and case_status in ('SUBMITTED', 'NEEDS_MORE_INFORMATION');
  insert into public.audit_events (case_id, event_type, actor_id, actor_role)
  values (p_case, 'REVIEW_STARTED', auth.uid(), 'reviewer');
  return true;
end $$;

create or replace function public.record_opinion(
  p_case uuid, p_outcome text, p_opinion text,
  p_evidence jsonb default '[]'::jsonb, p_limitations text default '',
  p_supersedes uuid default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_opinion uuid;
  v_correction boolean := p_supersedes is not null;
begin
  if not public.is_reviewer() then
    raise exception 'forbidden: reviewer role is not active for this user';
  end if;
  if not exists (select 1 from public.review_requests rr
                 where rr.case_id = p_case and rr.assigned_reviewer_id = auth.uid()
                   and rr.status = 'STARTED') then
    raise exception 'forbidden: only the assigned reviewer of an in-review case records opinions';
  end if;
  if p_outcome not in ('MORE_INFORMATION_REQUIRED', 'SOURCE_CLARIFICATION_RECOMMENDED',
                       'DOCUMENT_CORRECTION_REVIEW_RECOMMENDED', 'INSUFFICIENT_EVIDENCE',
                       'PREPARATION_GUIDANCE_REVIEWED') then
    raise exception 'invalid review outcome';
  end if;
  if v_correction and not exists (select 1 from public.review_opinions o
                                 where o.id = p_supersedes and o.case_id = p_case) then
    raise exception 'invalid correction target';
  end if;

  insert into public.review_opinions (case_id, reviewer_id, review_outcome, opinion_text, evidence_refs, limitations, supersedes_opinion_id)
  values (p_case, auth.uid(), p_outcome, p_opinion, p_evidence, p_limitations, p_supersedes)
  returning id into v_opinion;

  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata, related_record_id)
  values (p_case, case when v_correction then 'OPINION_CORRECTED' else 'OPINION_ADDED' end,
          auth.uid(), 'reviewer', jsonb_build_object('outcome', p_outcome), v_opinion);

  if p_outcome = 'MORE_INFORMATION_REQUIRED' then
    update public.cases set case_status = 'NEEDS_MORE_INFORMATION' where id = p_case;
  else
    update public.cases set case_status = 'REVIEWED' where id = p_case;
  end if;
  return v_opinion;
end $$;

-- ═══ 3. Active-profile gate for owner WRITES ═════════════════════════════
-- profiles.active now means something: suspended accounts cannot create new
-- cases, findings, consent rows or review requests (existing data stays
-- readable to its owner). The definer path (submit_case) checks it too.
create or replace function public.profile_active(target_user uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce((select p.active from public.profiles p where p.user_id = target_user), false) $$;

drop policy if exists cases_owner_insert on public.cases;
create policy cases_owner_insert on public.cases
  for insert to authenticated
  with check (owner_id = auth.uid() and public.profile_active(auth.uid()));

drop policy if exists findings_owner_insert on public.case_findings;
create policy findings_owner_insert on public.case_findings
  for insert to authenticated
  with check (
    exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
    and public.profile_active(auth.uid())
  );

drop policy if exists consent_owner_insert on public.consent_events;
create policy consent_owner_insert on public.consent_events
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and public.profile_active(auth.uid())
    and exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
  );

drop policy if exists review_requests_owner_insert on public.review_requests;
create policy review_requests_owner_insert on public.review_requests
  for insert to authenticated
  with check (
    exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
    and assigned_reviewer_id is null
    and public.profile_active(auth.uid())
  );

create or replace function public.submit_case(
  p_service text,
  p_review_reason text,
  p_findings jsonb,
  p_evidence_ids jsonb,
  p_consent_version text,
  p_idempotency_key text default null
) returns text
language plpgsql security definer set search_path = public
as $fn$
declare
  v_case uuid;
  v_reference text;
  v_finding jsonb;
  v_types text[] := array['NAME_COMPARISON','DOB_COMPARISON','ASSISTANT_FINDING'];
  v_states text[] := array['CONSISTENT','DISCREPANCY','MISSING','UNCONFIRMED','AMBIGUOUS','INVALID_FORMAT'];
  v_reasons text[] := array['DOCUMENT_DISCREPANCY','MISSING_CONFIRMATION','AMBIGUOUS_CONTEXT',
    'INSUFFICIENT_EVIDENCE','CONFLICTING_SOURCE','PENDING_SPECIALIST_REVIEW',
    'UNSUPPORTED_REQUIREMENT','LOW_QUALITY_EXTRACTION'];
begin
  if not public.profile_active(auth.uid()) then
    raise exception 'forbidden: this account is suspended and cannot submit new cases';
  end if;
  if p_service <> 'passport_reissue' then
    raise exception 'unsupported service scope';
  end if;
  if not (p_review_reason = any(v_reasons)) then
    raise exception 'invalid review reason';
  end if;
  if p_consent_version <> 'v1' then
    raise exception 'invalid consent version';
  end if;
  if jsonb_typeof(p_findings) <> 'array'
     or jsonb_array_length(p_findings) = 0 or jsonb_array_length(p_findings) > 10 then
    raise exception 'findings must be a non-empty array of at most 10 entries';
  end if;
  if jsonb_typeof(p_evidence_ids) <> 'array' then
    raise exception 'evidence references must be an array';
  end if;

  insert into public.cases (owner_id, service, idempotency_key)
  values (auth.uid(), p_service, coalesce(p_idempotency_key, 'k-' || gen_random_uuid()::text))
  returning id, public_reference into v_case, v_reference;

  for v_finding in select * from jsonb_array_elements(p_findings)
  loop
    if not (v_finding->>'type' = any(v_types)) then
      raise exception 'invalid finding type';
    end if;
    if not (v_finding->>'status' = any(v_states)) then
      raise exception 'invalid comparison status';
    end if;
    if v_finding->>'confirmed' not in ('true', 'false') then
      raise exception 'finding confirmation flag must be a boolean';
    end if;
    insert into public.case_findings (case_id, finding_type, comparison_status, confirmed, safe_summary)
    values (v_case, v_finding->>'type', v_finding->>'status', (v_finding->>'confirmed')::boolean,
            left(coalesce(v_finding->>'summary', 'structured finding'), 280));
  end loop;

  insert into public.consent_events (case_id, owner_id, consent_version)
  values (v_case, auth.uid(), p_consent_version);

  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata)
  values (v_case, 'CONSENT_RECORDED', auth.uid(), 'citizen', jsonb_build_object('version', p_consent_version));
  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata)
  values (v_case, 'CASE_SUBMITTED', auth.uid(), 'citizen',
          jsonb_build_object('reason', p_review_reason, 'evidence', p_evidence_ids));
  insert into public.audit_events (case_id, event_type, actor_id, actor_role)
  values (v_case, 'FINDING_CREATED', auth.uid(), 'citizen');

  return v_reference;
end $fn$;

revoke execute on function public.submit_case(text, text, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.submit_case(text, text, jsonb, jsonb, text, text) to authenticated;

revoke execute on function public.profile_active(uuid) from public, anon;
grant execute on function public.profile_active(uuid) to authenticated;
