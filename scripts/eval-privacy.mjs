#!/usr/bin/env node
/**
 * Privacy benchmark (Phase 20): 100 fictional cases, measured on
 *   A — JavaScript regex redaction (redactForInference)
 *   B — A + outbound defensive scrub (guard validation layer)
 *   C — Presidio service with Bangladesh recognizers (requires the local
 *       service: cd services/privacy && uvicorn app.main:app --port 8090)
 *   D — full defense-in-depth pipeline (guardOutbound: Presidio when
 *       available, raw-identifier validation always)
 *
 * Metrics: per-case leakage (an expected sensitive value survives in the
 * output), false-positive redactions on expected-clean cases, and per-entity
 * type recall. All cases are fictional; a zero-leak result on this set is
 * NOT proof that all real-world PII can be detected.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { redactForInference } from '../lib/civic/privacy.mjs';
import { guardOutbound } from '../lib/civic/privacy/guard.mjs';
import { presidioStatus, presidioAnonymize } from '../lib/civic/privacy/presidioClient.mjs';
import { defensiveScrub } from '../lib/civic/ai/generate.mjs';
import { detectLanguage } from '../lib/civic/lang.mjs';

const CASES = JSON.parse(readFileSync(new URL('../tests/fixtures/privacy-benchmark.json', import.meta.url)));

// Deterministic expected-value extractors per entity type (best effort over
// the fictional fixture — used only to measure leakage, never in production).
const VALUE_EXTRACTORS = {
  NID: (t) => t.match(/[\d০-৯][\d০-৯\s-]{7,}[\d০-৯]/g) || [],
  BD_PASSPORT_NUMBER: (t) => t.match(/[A-Za-z]{1,2}[\s-]?\d{6,8}/g) || [],
  BD_BIRTH_REGISTRATION: (t) => t.match(/[\d০-৯]{17}/g) || [],
  BD_PHONE_NUMBER: (t) => t.match(/\+?৮?৮?[\d০-৯][\d০-৯\s-]{9,}[\d০-৯]/g) || [],
  DATE_OF_BIRTH: (t) => t.match(/[\d০-৯]{1,4}[-/.][\d০-৯]{1,2}[-/.][\d০-৯]{1,4}/g) || [],
  PERSON: (t) => { const m = t.match(/(?:full name|name(?: in english)?|naam|নাম)\s*[:：=]\s*([^\n\r,;।:]+)/i); return m && m[1] ? [m[1].trim()] : []; },
  EMAIL: (t) => t.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/g) || [],
  URL: (t) => t.match(/https?:\/\/\S+/g) || [],
  BD_ADDRESS: (t) => (t.match(/(?:address|ঠিকানা|গ্রাম)\s*[:：=]\s*[^\r\n।]{3,}/gi) || []),
  APPLICATION_REFERENCE: (t) => t.match(/(?:DEMO|CIVIC|REF|APP)[-_][0-9a-zA-Z-]{2,12}/gi) || [],
};
const REDACTION_MARK = /\[(?:NAME|ID|DATE|PHONE|EMAIL|URL|NID|DOB|ADDRESS|PERSON|PASSPORT|BRC|REF)[^\]]*\]/i;

function expectedValuesOf(c) {
  const values = [];
  for (const type of c.entities) {
    for (const v of VALUE_EXTRACTORS[type] ? VALUE_EXTRACTORS[type](c.text) : []) {
      const clean = String(v).trim();
      if (clean.length >= 3) values.push(clean);
    }
  }
  return values;
}

async function evaluate() {
  const presidio = await presidioStatus();
  const systems = {
    A_regex: (t) => redactForInference(t).redacted,
    B_guardScrub: (t) => defensiveScrub(redactForInference(t).redacted),
    ...(presidio.available ? { C_presidio: (t) => null } : {}), // filled below (async)
    D_defenseInDepth: null, // async
  };
  const results = { runDate: new Date().toISOString(), presidioService: presidio, systems: {} };
  for (const name of Object.keys(systems)) results.systems[name] = { leak: 0, fp: 0, byType: {}, latencyMs: 0, ran: 0 };

  for (const c of CASES) {
    const expected = expectedValuesOf(c);
    for (const [name] of Object.entries(results.systems)) {
      const t0 = performance.now();
      let output;
      if (name === 'C_presidio') {
        const r = await presidioAnonymize(c.text);
        output = r.available ? r.text : c.text;
      } else if (name === 'D_defenseInDepth') {
        output = (await guardOutbound(c.text)).text;
      } else {
        output = systems[name](c.text);
      }
      const ms = performance.now() - t0;
      const sys = results.systems[name];
      sys.ran += 1;
      sys.latencyMs += ms;
      // Leakage: an expected sensitive value survives in the output.
      for (const value of expected) {
        if (output.includes(value)) {
          sys.leak += 1;
          for (const type of c.entities) sys.byType[type] = (sys.byType[type] || 0) + 1;
          break;
        }
      }
      // False positive: redaction applied to an expected-clean case.
      if (!c.entities.length && REDACTION_MARK.test(output)) sys.fp += 1;
    }
  }
  for (const sys of Object.values(results.systems)) {
    sys.latencyMs = +(sys.latencyMs / (sys.ran || 1)).toFixed(2);
  }
  results.caseCount = CASES.length;
  results.expectedClean = CASES.filter((c) => !c.entities.length).length;
  results.expectedSensitive = CASES.length - results.expectedClean;
  results.languages = { bn: CASES.filter((c) => detectLanguage(c.text) === 'bn').length, en: CASES.filter((c) => detectLanguage(c.text) === 'en').length, banglish: CASES.filter((c) => detectLanguage(c.text) === 'banglish').length, mixed: CASES.filter((c) => detectLanguage(c.text) === 'mixed').length };
  results.note = 'All fixtures are fictional. Zero leakage on this set is not proof that all real-world PII can be detected.';
  if (!presidio.available) results.systems.C_presidio = { notRun: true, reason: 'Presidio service unavailable: ' + (presidio.error || 'unknown') };
  mkdirSync('public/reports', { recursive: true });
  writeFileSync('public/reports/privacy-evaluation.json', JSON.stringify(results, null, 2));
  for (const [name, sys] of Object.entries(results.systems)) {
    if (sys.notRun) { console.log(name + ': NOT RUN —', sys.reason); continue; }
    const leakRate = results.expectedSensitive ? (sys.leak / results.expectedSensitive) : 0;
    console.log(`${name}: leak ${sys.leak}/${results.expectedSensitive} (rate ${(leakRate * 100).toFixed(1)}%) · FP ${sys.fp}/${results.expectedClean} · avg ${sys.latencyMs}ms`);
  }
  return results;
}

evaluate().catch((err) => { console.error(String(err?.message || err)); process.exit(1); });
