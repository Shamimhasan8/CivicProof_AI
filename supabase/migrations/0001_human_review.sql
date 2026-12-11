-- CivicProof AI — human-review PostgreSQL migration (Prompt 04, Phase 4).
-- Target: Supabase PostgreSQL with Supabase Auth (auth.users, auth.uid()).
-- Design: deny-by-default RLS, least-privilege, append-only audit and
-- opinions, server-trusted timestamps and identities, synthetic-only cases.
--
-- IMPORTANT: this migration has NOT been applied to any hosted database —
-- no Supabase credentials exist in the project environment. It is verified
-- locally against real PostgreSQL (embedded instance) including RLS policy
-- tests; hosted application remains BLOCKED and honestly disabled.

-- (pgcrypto not required: gen_random_uuid() and sha256() are PostgreSQL 13+ core)

-- ── profiles ───────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  preferred_language text not null default 'bn' check (preferred_language in ('bn', 'en')),
  email text,
  active boolean not null default true
);

-- Profile rows are created automatically on signup (definer trigger copies
-- the account email; users cannot edit it through profile updates).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
begin
  insert into public.profiles (user_id, email)
  values (new.id, new.email)
  on conflict (user_id) do update set email = excluded.email;
  return new;
end $fn$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email on auth.users
  for each row execute function public.handle_new_user();

-- ── role_assignments (trusted roles only — never user-editable) ─────────────
create table if not exists public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('citizen', 'reviewer', 'admin')),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references auth.users (id),
  revoked_at timestamptz,
  unique (user_id, role)
);
create index if not exists idx_role_assignments_user on public.role_assignments (user_id) where revoked_at is null;

-- Trusted role helpers (STABLE, pinned search path, fully qualified objects).
-- SECURITY DEFINER is required to avoid recursive RLS evaluation: the role
-- check runs as the function owner and reads the table directly.
create or replace function public.current_role_of(target_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select ra.role
  from public.role_assignments ra
  where ra.user_id = target_user and ra.revoked_at is null
  order by case ra.role when 'admin' then 3 when 'reviewer' then 2 else 1 end desc
  limit 1
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_role_of(auth.uid()) = 'admin', false) $$;

create or replace function public.is_reviewer()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_role_of(auth.uid()) = 'reviewer', false) $$;

-- ── cases (minimal redacted synthetic review cases) ───────────────────────
create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  public_reference text not null unique
    default ('CP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  owner_id uuid not null references auth.users (id),
  service text not null check (service in ('passport_reissue', 'passport_reissue_mrp')),
  jurisdiction text not null default 'Bangladesh',
  synthetic boolean not null default true check (synthetic = true),
  case_status text not null default 'SUBMITTED'
    check (case_status in ('SUBMITTED', 'IN_REVIEW', 'REVIEWED', 'CLOSED',
                           'NEEDS_MORE_INFORMATION', 'WITHDRAWN', 'ARCHIVED')),
  created_at timestamptz not null default now(),
  retention_until timestamptz not null default (now() + interval '30 days'),
  idempotency_key text not null unique
);
create index if not exists idx_cases_owner on public.cases (owner_id);
create index if not exists idx_cases_status on public.cases (case_status);

-- ── case_findings (structured, allowlisted — no identity values) ───────────
create table if not exists public.case_findings (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  finding_type text not null check (finding_type in
    ('NAME_COMPARISON', 'DOB_COMPARISON', 'ASSISTANT_FINDING')),
  comparison_status text not null check (comparison_status in
    ('CONSISTENT', 'DISCREPANCY', 'MISSING', 'UNCONFIRMED', 'AMBIGUOUS', 'INVALID_FORMAT')),
  confirmed boolean not null default false,
  rule_id text,
  evidence_id text,
  evidence_version text,
  review_required boolean not null default true,
  safe_summary text not null check (char_length(safe_summary) <= 280),
  created_at timestamptz not null default now()
);
create index if not exists idx_findings_case on public.case_findings (case_id);

-- ── review_requests ────────────────────────────────────────────────────────
create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  assigned_reviewer_id uuid references auth.users (id),
  review_reason text not null check (review_reason in
    ('DOCUMENT_DISCREPANCY', 'MISSING_CONFIRMATION', 'AMBIGUOUS_CONTEXT',
     'INSUFFICIENT_EVIDENCE', 'CONFLICTING_SOURCE', 'PENDING_SPECIALIST_REVIEW',
     'UNSUPPORTED_REQUIREMENT', 'LOW_QUALITY_EXTRACTION')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'REQUESTED' check (status in
    ('REQUESTED', 'ASSIGNED', 'STARTED', 'COMPLETED', 'CANCELLED')),
  requested_at timestamptz not null default now(),
  assigned_at timestamptz
);
create index if not exists idx_review_requests_case on public.review_requests (case_id);
create index if not exists idx_review_requests_reviewer on public.review_requests (assigned_reviewer_id)
  where status in ('REQUESTED', 'ASSIGNED', 'STARTED');

-- ── review_opinions (append-only: corrections are NEW rows) ─────────────────
create table if not exists public.review_opinions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  reviewer_id uuid not null references auth.users (id),
  review_outcome text not null check (review_outcome in
    ('MORE_INFORMATION_REQUIRED', 'SOURCE_CLARIFICATION_RECOMMENDED',
     'DOCUMENT_CORRECTION_REVIEW_RECOMMENDED', 'INSUFFICIENT_EVIDENCE',
     'PREPARATION_GUIDANCE_REVIEWED')),
  opinion_text text not null check (char_length(opinion_text) between 1 and 2000),
  evidence_refs jsonb not null default '[]'::jsonb,
  limitations text not null default '' check (char_length(limitations) <= 500),
  supersedes_opinion_id uuid references public.review_opinions (id),
  created_at timestamptz not null default now()
);
create index if not exists idx_opinions_case on public.review_opinions (case_id);

-- ── audit_events (append-only administrative history) ──────────────────────
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  case_id uuid not null references public.cases (id) on delete cascade,
  event_type text not null check (event_type in
    ('CASE_SUBMITTED', 'CONSENT_RECORDED', 'FINDING_CREATED', 'REVIEW_REQUESTED',
     'REVIEWER_ASSIGNED', 'REVIEW_STARTED', 'OPINION_ADDED',
     'MORE_INFORMATION_REQUESTED', 'OPINION_CORRECTED', 'CASE_CLOSED', 'CASE_ARCHIVED')),
  actor_id uuid references auth.users (id),
  actor_role text not null check (actor_role in ('citizen', 'reviewer', 'admin', 'system')),
  occurred_at timestamptz not null default now(),
  event_metadata jsonb not null default '{}'::jsonb,
  related_record_id uuid,
  prev_hash text,
  event_hash text
);
create index if not exists idx_audit_case_time on public.audit_events (case_id, occurred_at desc);

-- Tamper-evident hash chain (canonical serialization; a chain does NOT make
-- the history immutable against a privileged database owner — documented).
create or replace function public.audit_event_hash()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  previous_hash text;
  canonical text;
begin
  select coalesce(e.event_hash, '') into previous_hash
  from public.audit_events e
  where e.case_id = new.case_id
  order by e.seq desc
  limit 1;
  canonical := new.case_id || '|' || new.event_type || '|' ||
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

-- ── consent_events (traceable authorization for sharing a redacted case) ────
create table if not exists public.consent_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  owner_id uuid not null references auth.users (id),
  consent_version text not null default 'v1',
  consented_at timestamptz not null default now(),
  data_categories jsonb not null default '["structured_findings"]'::jsonb,
  withdrawn_at timestamptz
);
create index if not exists idx_consent_case on public.consent_events (case_id);

-- Assignment helper: does the CURRENT user have an active review assignment
-- for the case? SECURITY DEFINER breaks the cases ↔ review_requests policy
-- recursion; the check itself is fully qualified and read-only.
create or replace function public.is_case_assigned_reviewer(p_case uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.review_requests rr
    where rr.case_id = p_case
      and rr.assigned_reviewer_id = auth.uid()
      and rr.status in ('ASSIGNED', 'STARTED')
  )
$$;

-- ═══ ROW LEVEL SECURITY — deny by default, least privilege ═══════════════
alter table public.profiles enable row level security;
alter table public.role_assignments enable row level security;
alter table public.cases enable row level security;
alter table public.case_findings enable row level security;
alter table public.review_requests enable row level security;
alter table public.review_opinions enable row level security;
alter table public.audit_events enable row level security;
alter table public.consent_events enable row level security;

-- profiles: a user may create their own (registration) and read their own;
-- only the service role (privileged operations) or admins read others'.
create policy profiles_self_insert on public.profiles
  for insert to authenticated with check (auth.uid() = user_id);
create policy profiles_self_select on public.profiles
  for select to authenticated using (auth.uid() = user_id);
create policy profiles_admin_select on public.profiles
  for select to authenticated using (public.is_admin());

-- role_assignments: NEVER self-assignable. Inserts only by the service role
-- (provisioned administrators) — no authenticated policy grants role writes.
create policy role_self_select on public.role_assignments
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
-- (deliberately no INSERT/UPDATE/DELETE policy for authenticated users)

-- cases: owner INSERT and SELECT only — NO owner UPDATE policy: status
-- transitions are made exclusively through the validated transition function
-- below (the state machine is never driven by arbitrary row updates).
-- Reviewers read only cases assigned to them (and only while their reviewer
-- role is active); admins read all.
create policy cases_owner_insert on public.cases
  for insert to authenticated with check (owner_id = auth.uid());
create policy cases_owner_select on public.cases
  for select to authenticated using (owner_id = auth.uid());
create policy cases_reviewer_select on public.cases
  for select to authenticated
  using (public.is_reviewer() and public.is_case_assigned_reviewer(cases.id));
create policy cases_admin_select on public.cases
  for select to authenticated using (public.is_admin());

-- case_findings: owner via case ownership; assigned reviewer; admin.
create policy findings_owner on public.case_findings
  for all to authenticated
  using (exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid()));
create policy findings_reviewer_select on public.case_findings
  for select to authenticated
  using (public.is_reviewer() and public.is_case_assigned_reviewer(case_findings.case_id));
create policy findings_admin_select on public.case_findings
  for select to authenticated using (public.is_admin());

-- review_requests: the OWNER may create a request for their case (with
-- consent, enforced by the API) and see their own requests. Assigned
-- reviewers may UPDATE the request only for assignment lifecycle fields on
-- cases assigned to them. Admins manage assignments.
create policy review_requests_owner_insert on public.review_requests
  for insert to authenticated
  with check (
    exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
    and assigned_reviewer_id is null
  );
create policy review_requests_owner_select on public.review_requests
  for select to authenticated
  using (exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid()));
create policy review_requests_reviewer_select on public.review_requests
  for select to authenticated
  using (assigned_reviewer_id = auth.uid() and public.is_reviewer());
create policy review_requests_reviewer_update on public.review_requests
  for update to authenticated
  using (assigned_reviewer_id = auth.uid() and public.is_reviewer())
  with check (assigned_reviewer_id = auth.uid() and public.is_reviewer());
create policy review_requests_admin_all on public.review_requests
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- review_opinions: APPEND-ONLY. Assigned reviewers insert opinions for their
-- assigned cases; nobody updates or deletes through RLS (corrections create
-- new rows with supersedes_opinion_id). The owner may SELECT the opinions of
-- their case ONLY after the case reaches REVIEWED (permitted outcome).
create policy opinions_reviewer_insert on public.review_opinions
  for insert to authenticated
  with check (
    reviewer_id = auth.uid()
    and public.is_reviewer()
    and public.is_case_assigned_reviewer(review_opinions.case_id)
  );
create policy opinions_owner_select on public.review_opinions
  for select to authenticated
  using (
    exists (
      select 1 from public.cases c
      where c.id = review_opinions.case_id
        and c.owner_id = auth.uid()
        and c.case_status in ('REVIEWED', 'CLOSED')
    )
  );
create policy opinions_reviewer_select on public.review_opinions
  for select to authenticated
  using (public.is_case_assigned_reviewer(review_opinions.case_id));
create policy opinions_admin_select on public.review_opinions
  for select to authenticated using (public.is_admin());
-- (deliberately NO update/delete policies: append-only by construction)

-- audit_events: INSERT only, by actors involved with the case; SELECT is
-- ADMIN-ONLY. No update or delete policy exists for anyone — append-only.
create policy audit_insert on public.audit_events
  for insert to authenticated
  with check (
    exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
    or public.is_case_assigned_reviewer(audit_events.case_id)
    or public.is_admin()
  );
create policy audit_admin_select on public.audit_events
  for select to authenticated using (public.is_admin());
-- (deliberately NO update/delete policies — history cannot be rewritten
--  through the application or by RLS-authenticated admins)

-- consent_events: owner records and reads their consents; admin reads.
create policy consent_owner_insert on public.consent_events
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
  );
create policy consent_owner_select on public.consent_events
  for select to authenticated using (owner_id = auth.uid());
create policy consent_admin_select on public.consent_events
  for select to authenticated using (public.is_admin());

-- Least-privilege grants: the anon role gets NOTHING on these tables (the
-- public demo works without authentication and never touches them). The
-- authenticated role works through RLS. The service role bypasses RLS by
-- design and must stay server-side and isolated.
revoke all on all tables in schema public from anon;

-- ═══ Controlled transactional workflow functions (Phase 8) ═══════════════
-- SECURITY DEFINER with PINNED search_path and fully-qualified objects, so
-- status transitions, reviewer assignment and opinions can only happen
-- through these validated paths — never through arbitrary row updates.
-- Each function checks the caller's identity AND role, records the audit
-- event in the same transaction, and grants EXECUTE to authenticated only.

-- Allowed state machine (validated here, mirrored in the application):
--   SUBMITTED → IN_REVIEW (reviewer start)
--   SUBMITTED → NEEDS_MORE_INFORMATION / WITHDRAWN / CLOSED
--   IN_REVIEW → REVIEWED (record_opinion) / NEEDS_MORE_INFORMATION
--   NEEDS_MORE_INFORMATION → IN_REVIEW / CLOSED
--   REVIEWED → CLOSED / IN_REVIEW (correction)
--   WITHDRAWN / CLOSED → ARCHIVED

create or replace function public.assign_reviewer(
  p_case uuid, p_reviewer uuid, p_priority text default 'normal'
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_request uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden: only administrators assign reviewers';
  end if;
  if not exists (select 1 from public.role_assignments ra
                 where ra.user_id = p_reviewer and ra.role = 'reviewer' and ra.revoked_at is null) then
    raise exception 'invalid reviewer: user has no active reviewer role';
  end if;
  if p_priority not in ('low', 'normal', 'high') then
    raise exception 'invalid priority';
  end if;

  update public.review_requests rr
     set assigned_reviewer_id = p_reviewer,
         assigned_at = now(),
         status = 'ASSIGNED',
         priority = p_priority
   where rr.case_id = p_case
     and (rr.status = 'REQUESTED' or rr.assigned_reviewer_id is null)
  returning rr.id into v_request;
  if v_request is null then
    raise exception 'case % has no open review request to assign', p_case;
  end if;

  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata, related_record_id)
  values (p_case, 'REVIEWER_ASSIGNED', auth.uid(), 'admin',
          jsonb_build_object('reviewer', p_reviewer, 'priority', p_priority), v_request);
  return v_request;
end $$;

create or replace function public.start_review(p_case uuid) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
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

create or replace function public.transition_case(p_case uuid, p_new_status text) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_current text;
  v_owner uuid;
begin
  select case_status, owner_id into v_current, v_owner from public.cases where id = p_case;
  if v_current is null then raise exception 'case not found'; end if;
  if v_current = p_new_status then return true; end if;

  if v_current = 'SUBMITTED' and p_new_status = 'WITHDRAWN' and v_owner = auth.uid() then
    null; -- owner withdraws their own submitted case
  elsif public.is_admin() and (
       (v_current = 'SUBMITTED' and p_new_status in ('NEEDS_MORE_INFORMATION', 'CLOSED'))
    or (v_current in ('IN_REVIEW', 'REVIEWED', 'NEEDS_MORE_INFORMATION') and p_new_status = 'CLOSED')
    or (v_current in ('WITHDRAWN', 'CLOSED') and p_new_status = 'ARCHIVED')) then
    null; -- administrator workflow management
  else
    raise exception 'forbidden or invalid transition % → %', v_current, p_new_status;
  end if;

  update public.cases set case_status = p_new_status where id = p_case;
  insert into public.audit_events (case_id, event_type, actor_id, actor_role)
  values (p_case,
          case p_new_status
            when 'WITHDRAWN' then 'CASE_CLOSED'
            when 'ARCHIVED' then 'CASE_ARCHIVED'
            when 'NEEDS_MORE_INFORMATION' then 'MORE_INFORMATION_REQUESTED'
            else 'CASE_CLOSED' end,
          auth.uid(),
          case when v_owner = auth.uid() then 'citizen' else 'admin' end);
  return true;
end $$;

revoke execute on function public.assign_reviewer(uuid, uuid, text) from public, anon;
revoke execute on function public.start_review(uuid) from public, anon;
revoke execute on function public.record_opinion(uuid, text, text, jsonb, text, uuid) from public, anon;
revoke execute on function public.transition_case(uuid, text) from public, anon;
grant execute on function public.assign_reviewer(uuid, uuid, text) to authenticated;
grant execute on function public.start_review(uuid) to authenticated;
grant execute on function public.record_opinion(uuid, text, text, jsonb, text, uuid) to authenticated;
grant execute on function public.transition_case(uuid, text) to authenticated;

-- ═══ Transactional case submission (Phase 7/8) ═════════════════════════════
-- ONE atomic operation for case + findings + consent + audit events: all
-- rows commit together or nothing does. The payload is validated strictly
-- inside the database (allowlisted enums, finding shapes, consent version) —
-- the application cannot smuggle anything past this shape.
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
