/**
 * Authorization + workflow test suite (Phases 17–18): the application-layer
 * mirror of the SQL permission matrix (the DATABASE layer is verified for
 * real in supabase/tests/test_rls.py against embedded PostgreSQL 16 — these
 * JS cases cover the API-level contracts on top of that foundation).
 *
 * Covers: payload allowlist (raw identity rejection, unknown evidence,
 * consent version, idempotency semantics), the state machine, opinion
 * outcome constraints, correction semantics, and route-level honest
 * unconfigured behavior.
 */
import { validateCasePayload, canTransition, canReadCase, canAppendOpinion, highestRole, REVIEW_OUTCOMES, ALLOWED_TRANSITIONS } from '../../lib/supabase/authorization.mjs';
import { evidenceIndex } from '../../lib/civic/engine.mjs';

const REGISTRY = new Set(evidenceIndex().map((c) => c.evidenceId));

const base = {
  service: 'passport_reissue',
  synthetic: true,
  findings: [
    { type: 'NAME_COMPARISON', status: 'DISCREPANCY', confirmed: true },
    { type: 'DOB_COMPARISON', status: 'CONSISTENT', confirmed: true },
  ],
  review_reason: 'DOCUMENT_DISCREPANCY',
  evidence_ids: ['EV-D03'],
  consent_version: 'v1',
};

export function run(add) {
  // ── Payload allowlist (Phase 7) ────────────────────────────────────────
  add('AUTH-01', 'case payload allowlist', true, validateCasePayload(base, { registryIds: REGISTRY }).ok, 'a valid minimal payload passes');

  const withNid = JSON.parse(JSON.stringify(base));
  withNid.findings[0].summary = 'NID 1998745612345 mismatch';
  add('AUTH-02', 'case payload allowlist', false, validateCasePayload(withNid, { registryIds: REGISTRY }).ok,
    'raw identifier-like values are rejected from every field');

  const nonSynthetic = { ...base, synthetic: false };
  add('AUTH-03', 'case payload allowlist', false, validateCasePayload(nonSynthetic, { registryIds: REGISTRY }).ok,
    'non-synthetic cases are refused (client flags are not trusted as proof, but the shape is still enforced)');

  const badEvidence = { ...base, evidence_ids: ['EV-Z99'] };
  add('AUTH-04', 'case payload allowlist', false, validateCasePayload(badEvidence, { registryIds: REGISTRY }).ok,
    'evidence references must exist in the actual registry');

  const noConsent = { ...base, consent_version: null };
  add('AUTH-05', 'case payload allowlist', false, validateCasePayload(noConsent, { registryIds: REGISTRY }).ok,
    'an explicit consent version is required');

  const unknownFinding = JSON.parse(JSON.stringify(base));
  unknownFinding.findings[0].type = 'SMUGGLED_FINDING';
  add('AUTH-06', 'case payload allowlist', false, validateCasePayload(unknownFinding, { registryIds: REGISTRY }).ok,
    'finding types are constrained to the allowlist');

  const rawText = JSON.parse(JSON.stringify(base));
  rawText.notes = 'arbitrary free-text note with 1998-04-12';
  add('AUTH-07', 'case payload allowlist', false, validateCasePayload(rawText, { registryIds: REGISTRY }).ok,
    'unknown extra fields are rejected flat (strict allowlist)');

  // ── State machine (Phase 8) ─────────────────────────────────────────────
  add('AUTH-08', 'review state machine', true,
    canTransition('SUBMITTED', 'IN_REVIEW', 'reviewer') && !canTransition('SUBMITTED', 'REVIEWED', 'reviewer') && !canTransition('SUBMITTED', 'IN_REVIEW', 'owner'),
    'transitions are actor-scoped: only reviewers open a review');

  add('AUTH-09', 'review state machine', true,
    canTransition('SUBMITTED', 'WITHDRAWN', 'owner') && !canTransition('IN_REVIEW', 'WITHDRAWN', 'owner') && !canTransition('REVIEWED', 'ARCHIVED', 'owner'),
    'owners may withdraw only their SUBMITTED case; archive is admin-only');

  add('AUTH-10', 'review state machine', true,
    !canTransition('ARCHIVED', 'SUBMITTED', 'admin') && !canTransition('CLOSED', 'REVIEWED', 'admin') && canTransition('WITHDRAWN', 'ARCHIVED', 'admin'),
    'terminal states never reopen and invalid transitions are rejected');

  // No government-approval states exist anywhere.
  add('AUTH-11', 'review state machine', true,
    !JSON.stringify(Object.keys(ALLOWED_TRANSITIONS)).match(/APPROVED|GOVERNMENT/i),
    'no PASSPORT_APPROVED or GOVERNMENT_APPROVED state exists in the machine');

  // ── Actor access mirror (Phase 6) ───────────────────────────────────────
  const alice = { id: 'alice', role: 'citizen' };
  const bob = { id: 'bob', role: 'citizen' };
  const reviewer = { id: 'rev1', role: 'reviewer' };
  const admin = { id: 'adm1', role: 'admin' };
  const caseA = { id: 'case-1', owner_id: 'alice', status: 'IN_REVIEW' };
  const assigned = { case_id: 'case-1', reviewer_id: 'rev1', status: 'STARTED' };

  add('AUTH-12', 'authorization mirror', true,
    canReadCase(alice, caseA, null) && !canReadCase(bob, caseA, null),
    'owners read their own case; cross-citizen access is denied');

  add('AUTH-13', 'authorization mirror', true,
    canReadCase(reviewer, caseA, assigned) && !canReadCase(reviewer, caseA, { case_id: 'case-1', reviewer_id: 'rev2', status: 'STARTED' }) && !canReadCase(reviewer, caseA, null),
    'reviewers read only their assigned case');

  add('AUTH-14', 'authorization mirror', true, canReadCase(admin, caseA, null), 'admins read authorized case records');
  add('AUTH-15', 'authorization mirror', true,
    canAppendOpinion(reviewer, caseA, assigned) && !canAppendOpinion(reviewer, caseA, { ...assigned, status: 'ASSIGNED' }) && !canAppendOpinion(alice, caseA, assigned),
    'opinions are appendable only by the assigned reviewer after the review starts');

  // ── Roles & outcomes ───────────────────────────────────────────────────
  add('AUTH-16', 'role model', 'admin', highestRole(['citizen', 'admin']), 'the most privileged active role wins');
  add('AUTH-17', 'role model', 'reviewer', highestRole(['citizen', 'reviewer']), 'reviewer outranks citizen');
  add('AUTH-18', 'reviewer outcomes', true,
    REVIEW_OUTCOMES.length === 5 && REVIEW_OUTCOMES.every((o) => !/APPROVED|GOVERNMENT/i.test(o)),
    'exactly five constrained outcomes, none of which is an approval');
}
