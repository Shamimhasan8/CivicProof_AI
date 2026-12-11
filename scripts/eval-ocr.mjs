#!/usr/bin/env node
/**
 * Image OCR benchmark (Phase 20) — resolves the Prompt-03 blocker for real.
 * Executes ACTUAL Bengali + English OCR (tesseract.js 5.x, eng+ben trained
 * assets from the pinned CDN) over the generated fictional image fixtures
 * and measures, per variant and per split (template-split: templates 0–1
 * dev, 2–3 test):
 *   - field accuracy (name + DOB exact match after the SAME multilingual
 *     structured extraction the application uses — never a text-only proxy)
 *   - character error rate per extracted field
 *   - recognition latency per image
 *   - failure rate
 * Honest notes: synthesized clean-print images, not photographs of real
 * documents; accuracy on this set is NOT a claim about real-world OCR.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { extractStructuredFields } from '../lib/civic/documents/fields.mjs';
import { classifyDocument } from '../lib/civic/documents/classify.mjs';

const MANIFEST = JSON.parse(readFileSync(new URL('../tests/fixtures/ocr-images/manifest.json', import.meta.url)));

function cer(reference, hypothesis) {
  if (!reference) return hypothesis ? 1 : 0;
  if (!hypothesis) return 1;
  const a = [...reference];
  const b = [...hypothesis];
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return +(dp[a.length][b.length] / a.length).toFixed(3);
}

function bnToAsciiDigits(text) {
  const BN = '০১২৩৪৫৬৭৮৯';
  return String(text ?? '').replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));
}

async function main() {
  // tesseract.js loads from the node_modules bundle (pinned in package.json).
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng+ben');
  const results = [];
  try {
    for (const item of MANIFEST) {
      const imagePath = new URL('../' + item.path, import.meta.url).pathname;
      const t0 = performance.now();
      let text = '';
      let confidence = null;
      let error = null;
      try {
        const { data } = await worker.recognize(imagePath);
        text = data.text || '';
        confidence = typeof data.confidence === 'number' ? data.confidence : null;
      } catch (err) {
        error = String(err?.message || err).slice(0, 100);
      }
      const latencyMs = +(performance.now() - t0).toFixed(0);
      const structured = extractStructuredFields(text, {});
      const classification = classifyDocument(text, {});
      const expectedName = item.expected.name || '';
      const expectedDob = bnToAsciiDigits(item.expected.dob || '');
      const gotName = structured.fields.name.value || '';
      const gotDob = bnToAsciiDigits(structured.fields.dob.value || '');
      results.push({
        id: item.id,
        template: item.template,
        variant: item.variant,
        split: item.template <= 1 ? 'dev' : 'test',
        latencyMs,
        ocrConfidence: confidence,
        error,
        textSample: text.slice(0, 120).replace(/\n/g, ' '),
        name: { expected: expectedName, got: gotName, exact: gotName === expectedName, cer: cer(expectedName, gotName) },
        dob: { expected: expectedDob, got: gotDob, exact: gotDob === expectedDob, cer: cer(expectedDob, gotDob) },
        documentType: { expected: item.expected.document_type, got: classification.documentType, correct: classification.documentType === item.expected.document_type },
      });
    }
  } finally {
    await worker.terminate();
  }

  const by = (rows) => ({
    images: rows.length,
    nameExact: rows.filter((r) => r.name.exact).length,
    dobExact: rows.filter((r) => r.dob.exact).length,
    nameCer: rows.length ? +(rows.reduce((s, r) => s + r.name.cer, 0) / rows.length).toFixed(3) : null,
    dobCer: rows.length ? +(rows.reduce((s, r) => s + r.dob.cer, 0) / rows.length).toFixed(3) : null,
    typeCorrect: rows.filter((r) => r.documentType.correct).length,
    failures: rows.filter((r) => r.error).length,
    avgLatencyMs: rows.length ? +(rows.reduce((s, r) => s + r.latencyMs, 0) / rows.length).toFixed(0) : null,
  });
  const summary = {
    runDate: new Date().toISOString(),
    engine: 'tesseract.js (pinned dependency) eng+ben — real image OCR execution',
    fonts: 'Noto Sans Bengali (OFL) + Liberation Sans',
    honestNote: 'Synthesized clean-print fictional fixtures, not photographs of real documents. Field accuracy uses the application’s own multilingual structured extraction. Results on this set are NOT a claim about real-document OCR accuracy.',
    overall: by(results),
    dev: by(results.filter((r) => r.split === 'dev')),
    test: by(results.filter((r) => r.split === 'test')),
    byVariant: Object.fromEntries(
      [...new Set(results.map((r) => r.variant))].map((v) => [v, by(results.filter((r) => r.variant === v))])
    ),
  };
  mkdirSync('public/reports', { recursive: true });
  writeFileSync('public/reports/ocr-evaluation.json', JSON.stringify({ summary, cases: results }, null, 2));
  const s = summary;
  console.log(`overall: name ${s.overall.nameExact}/${s.overall.images} · dob ${s.overall.dobExact}/${s.overall.images} · type ${s.overall.typeCorrect}/${s.overall.images} · failures ${s.overall.failures} · avg ${s.overall.avgLatencyMs}ms`);
  console.log(`test split: name ${s.test.nameExact}/${s.test.images} · dob ${s.test.dobExact}/${s.test.images}`);
}

main().catch((err) => { console.error(String(err?.message || err)); process.exit(1); });
