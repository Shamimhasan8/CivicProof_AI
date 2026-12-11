#!/usr/bin/env node
/**
 * Opt-in live-provider verification (Phase 21). NOT part of the default
 * build suite: `npm run test:ai:live` explicitly requests real inference with
 * authorized credentials, bounded to three model calls. Where no provider
 * initializes, the run reports NOT CONFIGURED and exits 0 with an honest
 * note — no mock is ever substituted for a provider.
 */
import { answerQuery } from '../lib/civic/ai/generate.mjs';
import { providerStatus, verifyProvider, resolveAIConfig } from '../lib/civic/ai/provider.mjs';
import { modelCallCount, resetLimitsForTest } from '../lib/civic/ai/limits.mjs';

const BUDGET = 3; // bounded model-call budget for this verification run

async function main() {
  const config = resolveAIConfig();
  const status = await providerStatus(config);
  console.log('provider status:', status.state, '(', status.provider, ')');
  if (!status.available) {
    console.log('LIVE TEST SKIPPED — provider not configured/available:', status.reason);
    console.log('This is not a failure: the deterministic suite (npm test) covers validation machinery offline.');
    process.exit(0);
  }

  // 1 — controlled smoke: record the actual model identifier from the provider.
  const verification = await verifyProvider(config);
  console.log('controlled smoke:', verification.verified ? 'VERIFIED' : 'FAILED',
    verification.verified ? `model=${verification.model} reply=${JSON.stringify(verification.content)}` : verification.error);
  if (modelCallCount() >= BUDGET) { console.log('budget exhausted after smoke'); process.exit(verification.verified ? 0 : 1); }

  // 2 — end-to-end live answers, bounded by the budget.
  const queries = ['হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', 'amar passport hariye geche'];
  let ok = verification.verified;
  for (const q of queries) {
    if (modelCallCount() >= BUDGET) break;
    const result = await answerQuery(q, {});
    const validated = result.mode !== 'live' || result.claims.every((c) => !c.evidenceIds || c.evidenceIds.every((id) => result.evidence.some((e) => e.evidenceId === id)));
    console.log(`[${q.slice(0, 24)}…] mode=${result.mode} finding=${result.findingStatus} claims=${result.claims.length} validated=${validated}`);
    ok = ok && validated && ['live', 'offline', 'gated', 'compound'].includes(result.mode);
  }
  console.log('model calls consumed:', modelCallCount(), '(budget', BUDGET + ')');
  resetLimitsForTest();
  process.exit(ok ? 0 : 1);
}

main().catch((err) => { console.error(String(err?.message || err)); process.exit(1); });
