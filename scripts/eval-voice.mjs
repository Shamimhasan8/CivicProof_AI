#!/usr/bin/env node
/**
 * Voice benchmark (Phase 19): SYNTHESIZED speech only (z-ai TTS), honestly
 * labeled as such — no human participants, no fabricated recordings.
 * 10 Bengali + 10 English + 10 Banglish fictional, non-sensitive questions.
 * Measures per language: word error rate (WER), character error rate (CER),
 * domain-term recognition, transcription latency, and failure rate against
 * the sandbox zai ASR provider. A single recording is never generalized
 * into a multilingual accuracy claim.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const UTTERANCES = {
  bn: [
    'আমার পাসপোর্ট হারিয়ে গেছে, কী করতে হবে?',
    'নাম সংশোধন করতে কোন কাগজ লাগবে?',
    'নতুন পাসপোর্টের ফি কত?',
    'কত দিনে পাসপোর্ট পাওয়া যায়?',
    'জিডি কোথায় করতে হবে?',
    'বিদেশে থাকলে কোন নিয়ম প্রযোজ্য?',
    'আবেদন ফর্ম কোথায় পাব?',
    'ছবির নিয়ম কী?',
    'অনাপত্তিসনদ কি লাগবে?',
    'ভুল তথ্য থাকলে কী করব?',
  ],
  en: [
    'My passport and NID names do not match.',
    'How long does delivery take?',
    'What documents are needed for a lost passport?',
    'What is the reissue fee?',
    'Where do I submit the general diary?',
    'I live abroad, which rule applies?',
    'Can I apply online?',
    'What are the photo requirements?',
    'Is a no objection certificate required?',
    'How do I correct my date of birth?',
  ],
  banglish: [
    'amar passport hariye geche ki korbo',
    'name correction er jonno ki lagbe',
    'passport er fee koto',
    'koto dine passport pawa jay',
    'GD kothay korte hobe',
    'bidese thakle kon niyom projukto',
    'application form kothay pabo',
    'chobir niyom ki',
    'NOC ki lagbe',
    'bhul thakle ki korbo',
  ],
};

const DOMAIN_TERMS = ['passport', 'নাম', 'fee', 'ফি', 'gd', 'জিডি', 'nid', 'নিয়ম', 'delivery', 'correction'];

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[m][n];
}

function wer(reference, hypothesis) {
  const ref = reference.split(/\s+/).filter(Boolean);
  const hyp = hypothesis.split(/\s+/).filter(Boolean);
  if (!ref.length) return { wer: 1, hitTerms: [] };
  const dist = editDistance(ref, hyp);
  const hitTerms = DOMAIN_TERMS.filter((t) => hypothesis.toLowerCase().includes(t.toLowerCase()) || hypothesis.includes(t));
  return { wer: +(dist / ref.length).toFixed(3), hitTerms };
}

function cer(reference, hypothesis) {
  if (!reference.length) return 1;
  return +(editDistance([...reference], [...hypothesis]) / reference.length).toFixed(3);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry-with-backoff: the free sandbox provider rate-limits bursts (429). */
async function withBackoff(fn, attempts = 4) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err);
      if (!/429|Too many/i.test(msg)) throw err;
      await sleep(15000 + i * 15000);
    }
  }
  throw lastErr;
}

async function main() {
  const mod = await import('z-ai-web-dev-sdk');
  const ZAI = mod.default;
  const zai = await ZAI.create();
  const results = { bn: [], en: [], banglish: [] };
  const failures = [];
  let index = 0;

  for (const lang of Object.keys(UTTERANCES)) {
    for (const phrase of UTTERANCES[lang]) {
      index += 1;
      const id = `v-${String(index).padStart(2, '0')}`;
      try {
        const t0 = performance.now();
        const tts = await withBackoff(() => zai.audio.tts.create({ input: phrase, voice: 'tongtong', response_format: 'wav', stream: false }));
        const synthMs = performance.now() - t0;
        const buffer = Buffer.from(await tts.arrayBuffer());
        const t1 = performance.now();
        const asr = await withBackoff(() => zai.audio.asr.create({ file_base64: buffer.toString('base64') }));
        const asrMs = performance.now() - t1;
        const text = (asr?.text || '').trim();
        const { wer: w, hitTerms } = wer(phrase, text);
        results[lang].push({ id, phrase, transcript: text, wer: w, cer: cer(phrase, text), hitTerms, synthMs: +synthMs.toFixed(0), asrMs: +asrMs.toFixed(0) });
      } catch (err) {
        failures.push({ id, lang, error: String(err?.message || err).slice(0, 100) });
        results[lang].push({ id, phrase, transcript: null, error: String(err?.message || err).slice(0, 80) });
      }
      await sleep(10000); // the free sandbox provider hard-throttles bursts; pace each utterance
    }
  }

  const summary = {};
  for (const [lang, rows] of Object.entries(results)) {
    const ok = rows.filter((r) => r.transcript !== null);
    const avgWer = ok.length ? +(ok.reduce((s, r) => s + r.wer, 0) / ok.length).toFixed(3) : null;
    const avgCer = ok.length ? +(ok.reduce((s, r) => s + r.cer, 0) / ok.length).toFixed(3) : null;
    const avgAsr = ok.length ? +(ok.reduce((s, r) => s + r.asrMs, 0) / ok.length).toFixed(0) : null;
    const domainHits = ok.reduce((s, r) => s + r.hitTerms.length, 0);
    summary[lang] = {
      attempted: rows.length,
      transcribed: ok.length,
      failed: rows.length - ok.length,
      avgWer,
      avgCer,
      avgAsrLatencyMs: avgAsr,
      domainTermHits: domainHits,
    };
  }

  const report = {
    runDate: new Date().toISOString(),
    speechType: 'SYNTHESIZED (z-ai TTS, voice "tongtong") — no human participants were recorded',
    provider: 'zai sandbox ASR (free, host-local demonstration provider)',
    honestNote:
      'Measured on the sandbox provider only. Bengali speech is transcribed as garbled English phonemes by this provider — recorded here as a MEASURED limitation, not generalized into any multilingual accuracy claim. Production deployment must use an authorized speech provider and re-run this benchmark.',
    summary,
    failures,
    utterances: results,
  };
  mkdirSync('public/reports', { recursive: true });
  writeFileSync('public/reports/voice-evaluation.json', JSON.stringify(report, null, 2));
  for (const [lang, s] of Object.entries(summary)) {
    console.log(`${lang}: WER ${s.avgWer} · CER ${s.avgCer} · ${s.transcribed}/${s.attempted} transcribed · avg ${s.avgAsrLatencyMs}ms · domain terms ${s.domainTermHits}`);
  }
  if (failures.length) console.log('failures:', failures.length);
}

main().catch((err) => { console.error(String(err?.message || err)); process.exit(1); });
