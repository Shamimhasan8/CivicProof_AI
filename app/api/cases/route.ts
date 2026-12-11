/**
 * Citizen case submission API (Phase 7/14).
 *
 * POST /api/cases   — submit a minimal redacted synthetic review case
 * GET  /api/cases   — the caller's own cases (reference + status only)
 *
 * Controls: authentication required; strict payload allowlist; evidence IDs
 * validated against the REAL registry; idempotency keys; origin check;
 * no-store; transactional submission through the submit_case SQL function;
 * honest 503 when Supabase is unconfigured. Client-supplied owner IDs,
 * reviewer IDs and statuses are never trusted.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import { validateCasePayload } from '@/lib/supabase/authorization';
import { evidenceIndex } from '@/lib/civic/engine.mjs';

export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) {
    return NextResponse.json(
      { error: 'Review workflows are not configured on this deployment — nothing was stored.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  // Origin check for this state-changing request.
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== request.headers.get('host')) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in to submit a review case.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const size = Number(request.headers.get('content-length') || 0);
  if (size > 20000) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const validated = validateCasePayload(body);
  if (!validated.ok || !validated.value) {
    return NextResponse.json({ error: validated.error }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  const payload = validated.value;

  // Evidence references must exist in the actual registry.
  const registry = new Set(evidenceIndex().map((c: { evidenceId: string }) => c.evidenceId));
  for (const id of payload.evidence_ids as string[]) {
    if (!registry.has(id)) {
      return NextResponse.json({ error: `Unknown evidence reference: ${id}` }, { status: 400 });
    }
  }

  const supabase = await getSupabaseServerClient();
  const idempotency = typeof payload.idempotency_key === 'string' && payload.idempotency_key.length <= 64
    ? payload.idempotency_key
    : undefined;
  const { data: reference, error } = await supabase!.rpc('submit_case', {
    p_service: payload.service,
    p_review_reason: payload.review_reason,
    p_findings: payload.findings,
    p_evidence_ids: payload.evidence_ids,
    p_consent_version: payload.consent_version,
    ...(idempotency ? { p_idempotency_key: idempotency } : {}),
  });
  if (error) {
    if (String(error.message).includes('duplicate key')) {
      return NextResponse.json({ error: 'This case was already submitted (idempotency key).' }, { status: 409 });
    }
    return NextResponse.json({ error: 'The case could not be submitted.' }, { status: 400 });
  }
  return NextResponse.json(
    { reference, status: 'SUBMITTED', note: 'An authorized reviewer will examine the redacted findings. This is a preparation review, never a government decision.' },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function GET() {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const supabase = await getSupabaseServerClient();
  const { data: cases, error } = await supabase!
    .from('cases')
    .select('public_reference, case_status, service, created_at')
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) return NextResponse.json({ error: 'Cases could not be listed.' }, { status: 400 });
  return NextResponse.json({ cases: cases ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}
