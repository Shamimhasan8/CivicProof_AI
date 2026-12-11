/**
 * Reviewer workflow API (Phase 8/14).
 *
 * GET  /api/review              — the caller's assigned review queue
 * POST /api/review {action}    — start | opinion (append or correction)
 *
 * Every action runs through the validated SQL workflow functions; the API
 * layer validates shapes and outcomes first. Reviewer opinions are internal
 * preparation recommendations — never government decisions.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import { REVIEW_OUTCOMES } from '@/lib/supabase/authorization.mjs';

export async function GET() {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const supabase = await getSupabaseServerClient();
  const { data: queue, error } = await supabase!
    .from('review_requests')
    .select('id, case_id, review_reason, priority, status, requested_at, cases(public_reference, case_status, service)')
    .eq('assigned_reviewer_id', user.id)
    .in('status', ['ASSIGNED', 'STARTED'])
    .order('requested_at', { ascending: true })
    .limit(25);
  if (error) return NextResponse.json({ error: 'The queue could not be listed.' }, { status: 400 });
  return NextResponse.json({ queue: queue ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503 });
  }
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== request.headers.get('host')) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const caseId = typeof body.case_id === 'string' ? body.case_id : '';
  if (!/^[0-9a-f-]{36}$/i.test(caseId)) {
    return NextResponse.json({ error: 'A valid case reference is required.' }, { status: 400 });
  }
  const supabase = await getSupabaseServerClient();

  if (body.action === 'start') {
    const { error } = await supabase!.rpc('start_review', { p_case: caseId });
    if (error) {
      return NextResponse.json({ error: 'The review could not be started (not assigned to you, or invalid state).' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ status: 'IN_REVIEW' }, { headers: { 'Cache-Control': 'no-store' } });
  }

  if (body.action === 'opinion') {
    const outcome = String(body.outcome || '');
    if (!REVIEW_OUTCOMES.includes(outcome as never)) {
      return NextResponse.json({ error: 'Invalid review outcome.' }, { status: 400 });
    }
    const opinion = String(body.opinion || '').trim();
    if (opinion.length < 1 || opinion.length > 2000) {
      return NextResponse.json({ error: 'Opinion text must be 1–2000 characters.' }, { status: 400 });
    }
    if (/https?:\/\//.test(opinion)) {
      return NextResponse.json({ error: 'Opinion text must not contain URLs.' }, { status: 400 });
    }
    if (/\b\d{8,17}\b/.test(opinion)) {
      return NextResponse.json({ error: 'Opinion text must not contain identifier-like numbers.' }, { status: 400 });
    }
    const evidence = Array.isArray(body.evidence_refs)
      ? body.evidence_refs.filter((e) => typeof e === 'string' && /^EV-[A-Z]\d{2}$/.test(e as string)).slice(0, 10)
      : [];
    const limitations = String(body.limitations || '').slice(0, 500);
    const supersedes = typeof body.supersedes_opinion_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.supersedes_opinion_id)
      ? body.supersedes_opinion_id
      : null;
    const { data: opinionId, error } = await supabase!.rpc('record_opinion', {
      p_case: caseId,
      p_outcome: outcome,
      p_opinion: opinion,
      p_evidence: evidence,
      p_limitations: limitations,
      p_supersedes: supersedes,
    });
    if (error) {
      return NextResponse.json({ error: 'The opinion could not be recorded (not your assigned in-review case).' }, { status: 409 });
    }
    return NextResponse.json(
      { opinion_id: opinionId, note: 'Internal preparation recommendation recorded. Not a government decision.' },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}
