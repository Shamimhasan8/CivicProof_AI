/**
 * Authorization logic (pure, database-free) mirroring the SQL policies in
 * supabase/migrations/0001_human_review.sql. The database RLS is the real
 * boundary; these pure functions give the application layer the same rules
 * for UI gating, route guards and request validation — defense in depth,
 * never a replacement for RLS.
 */

export type Role = 'citizen' | 'reviewer' | 'admin';
export type CaseStatus =
  | 'SUBMITTED'
  | 'IN_REVIEW'
  | 'REVIEWED'
  | 'CLOSED'
  | 'NEEDS_MORE_INFORMATION'
  | 'WITHDRAWN'
  | 'ARCHIVED';

export type Actor = {
  id: string;
  role: Role;
} | null;

export const ROLE_HIERARCHY: Record<Role, number> = { citizen: 1, reviewer: 2, admin: 3 };

export function highestRole(roles: string[]): Role {
  let best: Role = 'citizen';
  for (const r of roles) {
    if (r === 'admin') return 'admin';
    if (r === 'reviewer') best = 'reviewer';
  }
  return best;
}

/** State machine (mirrors the SQL transition_case function exactly). */
export const ALLOWED_TRANSITIONS: Record<string, { to: CaseStatus[]; by: ('owner' | 'reviewer' | 'admin')[] }[]> = {
  SUBMITTED: [
    { to: ['IN_REVIEW'], by: ['reviewer'] },
    { to: ['NEEDS_MORE_INFORMATION', 'WITHDRAWN'], by: ['owner', 'admin'] },
    { to: ['CLOSED'], by: ['admin'] },
  ],
  IN_REVIEW: [
    { to: ['REVIEWED'], by: ['reviewer'] },
    { to: ['NEEDS_MORE_INFORMATION'], by: ['reviewer', 'admin'] },
    { to: ['CLOSED'], by: ['admin'] },
  ],
  NEEDS_MORE_INFORMATION: [
    { to: ['IN_REVIEW'], by: ['reviewer'] },
    { to: ['CLOSED'], by: ['admin'] },
  ],
  REVIEWED: [
    { to: ['CLOSED'], by: ['admin'] },
    { to: ['IN_REVIEW'], by: ['reviewer'] },
  ],
  WITHDRAWN: [{ to: ['ARCHIVED'], by: ['admin'] }],
  CLOSED: [{ to: ['ARCHIVED'], by: ['admin'] }],
  ARCHIVED: [],
};

export function canTransition(from: CaseStatus, to: CaseStatus, actorKind: 'owner' | 'reviewer' | 'admin'): boolean {
  const rules = ALLOWED_TRANSITIONS[from] || [];
  return rules.some((rule) => rule.to.includes(to) && rule.by.includes(actorKind));
}

/** Reviewer outcomes (constrained; never a government decision). */
export const REVIEW_OUTCOMES = [
  'MORE_INFORMATION_REQUIRED',
  'SOURCE_CLARIFICATION_RECOMMENDED',
  'DOCUMENT_CORRECTION_REVIEW_RECOMMENDED',
  'INSUFFICIENT_EVIDENCE',
  'PREPARATION_GUIDANCE_REVIEWED',
] as const;

export const REVIEW_REASONS = [
  'DOCUMENT_DISCREPANCY',
  'MISSING_CONFIRMMENT',
  'AMBIGUOUS_CONTEXT',
  'INSUFFICIENT_EVIDENCE',
  'CONFLICTING_SOURCE',
  'PENDING_SPECIALIST_REVIEW',
  'UNSUPPORTED_REQUIREMENT',
  'LOW_QUALITY_EXTRACTION',
] as const;

export const AUDIT_EVENT_TYPES = [
  'CASE_SUBMITTED',
  'CONSENT_RECORDED',
  'FINDING_CREATED',
  'REVIEW_REQUESTED',
  'REVIEWER_ASSIGNED',
  'REVIEW_STARTED',
  'OPINION_ADDED',
  'MORE_INFORMATION_REQUESTED',
  'OPINION_CORRECTED',
  'CASE_CLOSED',
  'CASE_ARCHIVED',
] as const;

/** Can this actor read this case? (application mirror of the RLS policies) */
export function canReadCase(
  actor: Actor,
  testCase: { id: string; owner_id: string; status: CaseStatus },
  assignment: { case_id: string; reviewer_id: string; status: string } | null,
): boolean {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  if (actor.id === testCase.owner_id) return true;
  if (actor.role === 'reviewer' && assignment && assignment.case_id === testCase.id && assignment.reviewer_id === actor.id && ['ASSIGNED', 'STARTED'].includes(assignment.status)) return true;
  return false;
}

/** Can this actor append an opinion to this case? */
export function canAppendOpinion(
  actor: Actor,
  testCase: { id: string; status: CaseStatus },
  assignment: { case_id: string; reviewer_id: string; status: string } | null,
): boolean {
  return Boolean(
    actor &&
    actor.role === 'reviewer' &&
    assignment &&
    assignment.case_id === testCase.id &&
    assignment.reviewer_id === actor.id &&
    assignment.status === 'STARTED' &&
    ['IN_REVIEW', 'REVIEWED'].includes(testCase.status)
  );
}

/** Is the finding payload within the strict submission allowlist? */
export const FINDING_TYPES = ['NAME_COMPARISON', 'DOB_COMPARISON', 'ASSISTANT_FINDING'] as const;
export const COMPARISON_STATES = ['CONSISTENT', 'DISCREPANCY', 'MISSING', 'UNCONFIRMED', 'AMBIGUOUS', 'INVALID_FORMAT'] as const;
export const CASE_SERVICES = ['passport_reissue', 'passport_reissue_mrp'] as const;
export const CONSENT_VERSION = 'v1' as const;

export function validateCasePayload(payload: unknown): { ok: boolean; error?: string; value?: Record<string, unknown> } {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'A case payload object is required.' };
  const p = payload as Record<string, unknown>;
  if (p.service !== 'passport_reissue') return { ok: false, error: 'Unsupported service scope.' };
  if (p.synthetic !== true) return { ok: false, error: 'Only synthetic demonstration cases are accepted.' };
  if (!Array.isArray(p.findings) || p.findings.length === 0 || p.findings.length > 10) {
    return { ok: false, error: 'Findings must be a non-empty array (max 10).' };
  }
  for (const f of p.findings) {
    if (!f || typeof f !== 'object') return { ok: false, error: 'Invalid finding entry.' };
    if (!FINDING_TYPES.includes(f.type as never)) return { ok: false, error: 'Invalid finding type.' };
    if (!COMPARISON_STATES.includes(f.status as never)) return { ok: false, error: 'Invalid comparison status.' };
    if (typeof f.confirmed !== 'boolean') return { ok: false, error: 'Finding confirmation flag required.' };
  }
  if (!REVIEW_REASONS.includes(p.review_reason as never)) return { ok: false, error: 'Invalid review reason.' };
  if (!Array.isArray(p.evidence_ids)) return { ok: false, error: 'Evidence references required (may be empty).' };
  for (const id of p.evidence_ids) {
    if (typeof id !== 'string' || !/^EV-[A-Z]\d{2}$/.test(id)) return { ok: false, error: 'Invalid evidence reference.' };
  }
  if (p.consent_version !== CONSENT_VERSION) return { ok: false, error: 'Consent version mismatch.' };
  // The allowlist rejects anything identity-bearing.
  const serialized = JSON.stringify(payload);
  if (/\b\d{8,17}\b|[০-৯]{8,}/.test(serialized)) return { ok: false, error: 'Raw identifier-like values are not accepted in case payloads.' };
  return { ok: true, value: p };
}
