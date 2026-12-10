/**
 * Registry invariant suite. Runs inside tests/evaluate.mjs so registry
 * integrity is checked at build time on the exact deploying tree.
 */
import { sources } from '../../lib/civic/evidence/registry.mjs';
import { rules, evidenceIndex, registryStats } from '../../lib/civic/engine.mjs';
import { validateRegistry, evidenceManifest } from '../../lib/civic/evidence/schema.mjs';

export function run(add) {
  const evidence = evidenceIndex();
  const report = validateRegistry({ sources, evidence, rules });
  const manifest = evidenceManifest(evidence);
  const stats = registryStats();

  add('REG-01', 'registry invariants', true, report.valid,
    report.errors.slice(0, 3).join('; ') || 'schema + integrity invariants hold');
  add('REG-02', 'registry invariants', manifest.chunkCount, evidence.length,
    'manifest covers every chunk');
  add('REG-03', 'registry invariants', true,
    stats.registered === sources.length && stats.rules === rules.length && stats.evidenceRecords === evidence.length,
    'dynamic counts always match the registry (no hardcoded totals)');
  add('REG-04', 'registry invariants', true,
    stats.specialistReviewed === 0 && stats.reviewPending === evidence.length,
    'no record claims specialist review without reviewer evidence');
  const blocked = new Set(sources
    .filter((s) => ['DISCOVERY_ONLY', 'UNAVAILABLE_FROM_ENVIRONMENT', 'LINKED_DOCUMENT_EXTRACT_FAILED'].includes(s.accessStatus))
    .map((s) => s.id));
  add('REG-05', 'registry invariants', true,
    evidence.every((e) => !blocked.has(e.sourceId)) && rules.every((r) => !blocked.has(r.source)),
    'no blocked or discovery-only source supplies supporting evidence');
  add('REG-06', 'registry invariants', true,
    evidence.filter((e) => e.sourceId === 'SRC-02').every((e) => e.retrievedAt === '2026-12-10'),
    'directly retrieved charter evidence carries the direct retrieval date');
  const circular = evidence.find((e) => e.evidenceId === 'EV-D10');
  add('REG-07', 'registry invariants', true,
    !!circular && circular.originalPassage.includes('১৮ ফেব্রুয়ারি ২০২৫') && circular.limitations.length > 0,
    'correction circular referenced precisely; full text explicitly not obtained');
  add('REG-08', 'registry invariants', true,
    sources.filter((s) => s.accessStatus === 'DIRECTLY_RETRIEVED').every((s) => s.documentHash && s.snapshotPath),
    'every directly retrieved source has a document hash and archived snapshot');
  return report;
}
