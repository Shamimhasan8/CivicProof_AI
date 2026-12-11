/**
 * Capability registry suite (Prompt 06, Phase 2): the centralized registry is
 * consistent, honest, and consumers cannot render a status it does not carry.
 * Also asserts the registry's honesty rules:
 *  - neural embeddings never claim implementation
 *  - every runtime-verified capability has a date and environment
 *  - every capability carries at least one limitation
 *  - planned capabilities never claim runtime verification
 */
import { capabilities, capability, capabilityBadge, capabilityMatrix, CAPABILITY_STATUS } from '../../lib/civic/capabilities/registry.mjs';

export async function run(add) {
  // Registry shape: unique ids, required fields, non-empty limitations.
  const ids = capabilities.map((c) => c.id);
  add('CAP-01', 'capability registry', true, new Set(ids).size === capabilities.length, 'capability ids are unique');
  add('CAP-02', 'capability registry', true,
    capabilities.every((c) => Object.values(CAPABILITY_STATUS).includes(c.implementation)),
    'every capability carries a valid implementation status');
  add('CAP-03', 'capability registry', true,
    capabilities.every((c) => Array.isArray(c.limitations) && c.limitations.length >= 1),
    'every capability carries at least one honest limitation');
  add('CAP-04', 'capability registry', true,
    capabilities.every((c) => c.runtime !== 'runtime-verified' || (c.verifiedAt && c.verifiedEnv)),
    'every runtime-verified capability records its verification date and environment');
  add('CAP-05', 'capability registry', true,
    capabilities.every((c) => c.implementation !== 'planned' || (c.runtime === 'not-configured' && !c.deployedConfig && !c.localTested)),
    'planned capabilities never claim tests, deployment or runtime verification');

  // Honesty distinctions the prompt mandates.
  const emb = capability('neural-embeddings');
  add('CAP-06', 'capability registry', true,
    emb.implementation === 'planned' && emb.runtime === 'not-configured',
    'neural embeddings are planned, never claimed as implemented');
  const hybrid = capability('hashed-hybrid-retrieval');
  add('CAP-07', 'capability registry', true,
    hybrid.implementation === 'implemented' &&
      hybrid.limitations.some((l) => /NOT neural/i.test(l)),
      'hashed-vector retrieval is implemented and explicitly labeled NOT neural');
  const llm = capability('llm-generation');
  add('CAP-08', 'capability registry', true,
    llm.implementation === 'implemented' && llm.limitations.some((l) => /never authors|availability depends/i.test(l)),
    'LLM generation is implemented with honest runtime-availability limitations');
  const supa = capability('supabase-auth-review');
  add('CAP-09', 'capability registry', true,
    supa.runtime === 'local-verification-only' && supa.limitations.some((l) => /auth shim/i.test(l)),
    'Supabase verification is local-only and never presented as hosted authentication');
  const presidio = capability('presidio-service');
  add('CAP-10', 'capability registry', true,
    presidio.runtime === 'local-verification-only' && !presidio.deployedConfig,
    'Presidio local tests are never presented as production deployment');
  const voice = capability('voice-input');
  add('CAP-11', 'capability registry', true,
    voice.limitations.some((l) => /NOT Bengali-capable|Bengali WER/i.test(l)),
    'voice limitations state the measured Bengali failure honestly');

  // Badge honesty: no global implemented badge; unknown ids throw.
  add('CAP-12', 'capability registry', true,
    capabilityBadge('bm25-retrieval').tone === 'green' &&
      capabilityBadge('neural-embeddings').tone === 'neutral' &&
      capabilityBadge('supabase-auth-review').tone === 'amber',
    'badges distinguish verified / not-configured / local-only');
  let threw = false;
  try { capability('does-not-exist'); } catch { threw = true; }
  add('CAP-13', 'capability registry', true, threw, 'unknown capability ids throw (silent unknowns hide lies)');

  // Machine-readable export consistency.
  const m = capabilityMatrix();
  add('CAP-14', 'capability registry', true,
    m.count === capabilities.length &&
      m.implemented + m.planned === capabilities.length &&
      m.runtimeVerified + m.localOnly + m.notConfigured <= capabilities.length,
    'capabilityMatrix counts are internally consistent');

  return { capabilities: capabilities.length };
}
