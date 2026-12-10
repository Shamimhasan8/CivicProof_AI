/**
 * Strict schema and invariant validation for the official evidence registry.
 *
 * Zod validates the shape of every source and evidence record; the invariant
 * checks in validateRegistry() enforce the integrity rules that keep the
 * registry honest:
 *   - stable, unique identifiers
 *   - every evidence record references a registered source and known rules
 *   - content hashes always match the passage text (SHA-256)
 *   - only allowlisted official hosts are accepted
 *   - discovery-only / unavailable sources can never support a rule
 *   - review status is always explicit; "reviewed" requires reviewer evidence
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

export const ACCESS_STATUS = [
  'DIRECTLY_RETRIEVED',
  'INDEXED_EXCERPT',
  'LINKED_DOCUMENT_EXTRACT_FAILED',
  'DISCOVERY_ONLY',
  'UNAVAILABLE_FROM_ENVIRONMENT',
] ;
export const REVIEW_STATUS = ['PENDING', 'REVIEWED', 'CONFLICTING', 'SUPERSEDED'] ;
export const EVIDENCE_SERVICES = ['passport_reissue', 'passport_reissue_mrp', 'grievance', 'general'] ;
export const LANGUAGES = ['bn', 'en', 'mixed'] ;

/** Official hosts allowed in the registry. Anything else is rejected. */
export const ALLOWED_HOSTS = [
  'www.epassport.gov.bd',
  'epassport.gov.bd',
  'dip.gov.bd',
  'www.dip.gov.bd',
  'www.grs.gov.bd',
  'www.mygov.bd',
  // National CMS object-storage bucket that serves DIP's linked documents
  // (referenced directly from the dip.gov.bd citizen charter HTML).
  'objectstorage.ap-dcc-gazipur-1.oraclecloud15.com',
];

export const SourceRecord = z.object({
  id: z.string().regex(/^SRC-\d{2}$/),
  title: z.string().min(1),
  authority: z.string().min(1),
  url: z.string().url(),
  published: z.string().nullable(),
  lastUpdate: z.string().nullable(),
  jurisdiction: z.literal('Bangladesh'),
  serviceScope: z.string().min(1),
  accessStatus: z.enum(ACCESS_STATUS),
  retrievalMethod: z.string().min(1),
  retrievedAt: z.string().min(4),
  sourceVersion: z.string().min(1),
  documentHash: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  documentBytes: z.number().int().positive().nullable(),
  snapshotPath: z.string().nullable(),
  status: z.string().min(1),
  access: z.string().min(1),
  scope: z.string().min(1),
  limitations: z.array(z.string()),
});

export const EvidenceRecord = z.object({
  evidenceId: z.string().regex(/^EV-[A-Z]\d{2}$/),
  sourceId: z.string().regex(/^SRC-\d{2}$/),
  ruleIds: z.array(z.string().regex(/^R\d{2}$/)),
  jurisdiction: z.literal('Bangladesh'),
  service: z.enum(EVIDENCE_SERVICES),
  clauseReference: z.string().min(1),
  originalPassage: z.string().min(8),
  language: z.enum(LANGUAGES),
  effectiveDate: z.null(),
  retrievedAt: z.string().min(4),
  reviewStatus: z.enum(REVIEW_STATUS),
  applicability: z.object({
    condition: z.string().nullable(),
    conditionState: z.enum(['TRUE', 'FALSE', 'UNKNOWN', 'ALWAYS']).nullable(),
  }),
  exceptions: z.array(z.string()),
  limitations: z.array(z.string()),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export function computeContentHash(passage) {
  return createHash('sha256').update(passage, 'utf8').digest('hex');
}

/**
 * @param {{sources:any[], evidence:any[], rules:any[]}} registry
 * @returns {{valid:boolean, errors:string[], checked:string[]}}
 */
export function validateRegistry({ sources, evidence, rules }) {
  const errors = [] ;
  const checked = [] ;
  const push = (label, ok, detail) => { checked.push(label); if (!ok) errors.push(label + (detail ? ': ' + detail : '')); };

  const zodFail = (kind, items) => items.forEach((item, i) => {
    const schema = kind === 'source' ? SourceRecord : EvidenceRecord;
    const parsed = schema.safeParse(item);
    if (!parsed.success) push(`schema ${kind}[${i}] (${item?.id || item?.evidenceId || '?'})`, false, parsed.error.issues[0]?.message);
  });
  zodFail('source', sources);
  zodFail('evidence', evidence);

  const sourceIds = new Set(sources.map((s) => s.id));
  const ruleIds = new Set(rules.map((r) => r.id));
  push('unique source ids', sources.length === sourceIds.size);
  push('unique rule ids', rules.length === ruleIds.size);
  push('unique evidence ids', evidence.length === new Set(evidence.map((e) => e.evidenceId)).size);

  for (const e of evidence) {
    if (!sourceIds.has(e.sourceId)) push(`evidence ${e.evidenceId} source exists`, false, e.sourceId);
    for (const rid of e.ruleIds) if (!ruleIds.has(rid)) push(`evidence ${e.evidenceId} rule exists`, false, rid);
    if (computeContentHash(e.originalPassage) !== e.contentHash) push(`evidence ${e.evidenceId} content hash matches`, false);
    if (e.reviewStatus === 'REVIEWED' && !e.reviewedBy) push(`evidence ${e.evidenceId} reviewer recorded`, false, 'REVIEWED status requires reviewer evidence');
  }

  for (const s of sources) {
    let host = '' ;
    try { host = new URL(s.url).hostname; } catch { push(`source ${s.id} url parses`, false, s.url); }
    if (host && !ALLOWED_HOSTS.includes(host)) push(`source ${s.id} host allowlisted`, false, host);
    const nonRetrievable = ['DISCOVERY_ONLY', 'UNAVAILABLE_FROM_ENVIRONMENT', 'LINKED_DOCUMENT_EXTRACT_FAILED'];
    if (nonRetrievable.includes(s.accessStatus)) {
      const hasEvidence = evidence.some((e) => e.sourceId === s.id);
      if (hasEvidence) push(`source ${s.id} has no ingested evidence`, false, 'non-retrievable source must not supply passages');
    }
    if (s.accessStatus === 'DIRECTLY_RETRIEVED' && !s.documentHash) push(`source ${s.id} has document hash`, false);
  }

  const retrievable = new Set(sources.filter((s) => !['DISCOVERY_ONLY', 'UNAVAILABLE_FROM_ENVIRONMENT', 'LINKED_DOCUMENT_EXTRACT_FAILED'].includes(s.accessStatus)).map((s) => s.id));
  for (const r of rules) {
    if (!sourceIds.has(r.source)) push(`rule ${r.id} source exists`, false, r.source);
    else if (!retrievable.has(r.source)) push(`rule ${r.id} source is retrievable`, false, r.source);
    for (const ev of r.evidenceIds || []) if (!evidence.some((e) => e.evidenceId === ev)) push(`rule ${r.id} evidence exists`, false, ev);
  }

  push('every evidence record has explicit review status', evidence.every((e) => REVIEW_STATUS.includes(e.reviewStatus)));

  return { valid: errors.length === 0, errors, checked };
}

/**
 * Reproducible manifest of the evidence corpus: stable ordering, corpus hash
 * over passage text, and chunk identifiers. Same corpus in => same manifest.
 */
export function evidenceManifest(evidence) {
  const sorted = [...evidence].sort((a, b) => a.evidenceId.localeCompare(b.evidenceId));
  const corpusHash = computeContentHash(sorted.map((e) => e.evidenceId + '\n' + e.originalPassage).join('\n---\n'));
  return {
    corpusHash,
    chunkCount: sorted.length,
    chunkIds: sorted.map((e) => e.evidenceId),
    reviewPending: sorted.filter((e) => e.reviewStatus === 'PENDING').length,
    services: [...new Set(sorted.map((e) => e.service))].sort(),
  };
}
