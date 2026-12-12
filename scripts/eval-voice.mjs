#!/usr/bin/env node
/**
 * Voice benchmark (Phase 19; PROVIDER-AWARE since v2.6.1): SYNTHESIZED speech
 * only, honestly labeled as such — no human participants, no fabricated
 * recordings, no mocked transcripts. 10 Bengali + 10 English + 10 Banglish
 * fictional, non-sensitive questions.
 *
 * Provider-awareness contract:
 *  - The script resolves the SAME canonical transcription configuration as
 *    production (lib/civic/voice/transcribe.mjs: resolveTranscriptionConfig)
 *    and evaluates the ACTUALLY SELECTED provider and model — it no longer
 *    hardcodes the Z.ai sandbox ASR.
 *  - It refuses to run unless AI_TRANSCRIPTION_ENABLED is explicitly true
 *    (the same gate as the /api/transcribe route) so a benchmark can never
 *    silently "enable" voice.
 *  - Fixture synthesis: the sandbox provider uses z-ai TTS; the openai
 *    provider uses /audio/speech. Every ASR call goes through the
 *    production transcribeAudio() path — the measured model is the model a
 *    citizen recording would hit.
 *  - A single run is never generalized into a multilingual accuracy claim;
 *    measured per-language WER/CER/failures are recorded per provider.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolveTranscriptionConfig, voiceEnabled, transcribeAudio } from '../lib/civic/voice/transcribe.mjs';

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
      await sleep(30000 + i * 30000);
    }
  }
  throw lastErr;
}

/** Synthesize one fixture through the SELECTED provider's own TTS path. */
async function synthesize(phrase, provider, zai) {
  if (provider === 'zai') {
    const tts = await withBackoff(() => zai.audio.tts.create({ input: phrase, voice: 'tongtong', response_format: 'wav', stream: false }));
    return { bytes: Buffer.from(await tts.arrayBuffer()), synthesisModel: 'zai-tts (voice "tongtong")' };
  }
  // openai fixture synthesis: the provider's own speech endpoint.
  const res = await fetch((process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') + '/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', input: phrase, voice: 'alloy', response_format: 'wav' }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error('fixture synthesis failed: HTTP ' + res.status);
  return { bytes: Buffer.from(await res.arrayBuffer()), synthesisModel: 'gpt-4o-mini-tts (voice "alloy")' };
}

async function main() {
  // 1. The explicit-enable gate (identical to the production route).
  if (!voiceEnabled()) {
    console.error('REFUSED: AI_TRANSCRIPTION_ENABLED is not explicitly true. The benchmark applies the same gate as /api/transcribe and never implicitly enables voice.');
    process.exit(2);
  }
  // 2. The canonical provider/model actually configured for this deployment.
  const resolved = resolveTranscriptionConfig();
  if (!resolved.valid) {
    console.error('REFUSED: ' + resolved.reason);
    process.exit(2);
  }
  const provider = String(resolved.provider);
  const model = String(resolved.model);
  if (provider === 'openai' && !process.env.OPENAI_API_KEY) {
    console.error('REFUSED: the selected provider is openai but OPENAI_API_KEY is absent — nothing can be measured without authorized credentials. Production voice stays disabled.');
    process.exit(2);
  }

  // 3. Fixture synthesis source (the provider's own TTS path; zai only where
  //    the sandbox SDK initializes on this host).
  let zai = null;
  if (provider === 'zai') {
    const mod = await import('z-ai-web-dev-sdk');
    zai = await mod.default.create();
  }

  console.log(`provider=${provider} model=${model} (production path: transcribeAudio)`);

  const results = { bn: [], en: [], banglish: [] };
  const failures = [];
  let index = 0;
  const paceMs = Number(process.env.VOICE_EVAL_PACE_MS) > 0
    ? Number(process.env.VOICE_EVAL_PACE_MS)
    : (provider === 'zai' ? 15000 : 800); // the free sandbox provider hard-throttles bursts

  for (const lang of Object.keys(UTTERANCES)) {
    for (const phrase of UTTERANCES[lang]) {
      index += 1;
      const id = `v-${String(index).padStart(2, '0')}`;
      try {
        const t0 = performance.now();
        const { bytes, synthesisModel } = await synthesize(phrase, provider, zai);
        const synthMs = performance.now() - t0;
        const t1 = performance.now();
        // 4. The ACTUAL production transcription path with the SELECTED model.
        const asr = await transcribeAudio(bytes, 'fixture.wav', { provider, transcriptionModel: model });
        const asrMs = performance.now() - t1;
        if (!asr.available) throw new Error(asr.error || 'transcription unavailable');
        const text = (asr.text || '').trim();
        const { wer: w, hitTerms } = wer(phrase, text);
        results[lang].push({ id, phrase, transcript: text, wer: w, cer: cer(phrase, text), hitTerms, synthMs: +synthMs.toFixed(0), asrMs: +asrMs.toFixed(0), synthesisModel });
      } catch (err) {
        failures.push({ id, lang, error: String(err?.message || err).slice(0, 100) });
        results[lang].push({ id, phrase, transcript: null, error: String(err?.message || err).slice(0, 80) });
      }
      await sleep(paceMs);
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
    providerAware: true,
    speechType: 'SYNTHESIZED via the selected provider TTS — no human participants were recorded',
    provider,
    model,
    invocationPath: 'lib/civic/voice/transcribe.mjs transcribeAudio() — the same production path as /api/transcribe',
    honestNote:
      provider === 'zai'
        ? 'Measured on the sandbox provider only (host-local demonstration; never a production deployment). Bengali speech is transcribed as garbled English phonemes by this provider — recorded here as a MEASURED limitation, not generalized into any multilingual accuracy claim. Production deployment must use an authorized speech provider and re-run this benchmark.'
        : 'Measured with authorized OpenAI credentials through the production transcription path. Results apply to this account, model and fixture set only; they are measurements, not guarantees.',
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
