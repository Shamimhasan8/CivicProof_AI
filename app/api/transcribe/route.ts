/**
 * POST /api/transcribe (Phase 12.2) — bounded server-side transcription.
 *
 * Controls: multipart audio only; MIME + container-signature validation;
 * 1.5 MB bound (≈30 s of speech at demo bitrates); per-IP request window;
 * a SEPARATE daily transcription budget; no audio persistence (in-memory
 * consumption); safe errors. The citizen's privacy boundary is disclosed in
 * the UI BEFORE recording: audio goes to the external provider BEFORE any
 * text redaction can happen.
 */
import { NextRequest, NextResponse } from 'next/server';
import { resolveAIConfig } from '@/lib/civic/ai/provider.mjs';
import { consumeAIRequest, consumeBudget } from '@/lib/civic/ai/limits.mjs';
import { audioSignatureOk, transcribeAudio, transcriptionConfig } from '@/lib/civic/voice/transcribe.mjs';

export const runtime = 'nodejs';
const MAX_BYTES = 1_500_000;

export async function POST(request: NextRequest) {
  try {
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
    // Voice policy closure (Prompt 06 Phase 1.6): transcription is gated and
    // budgeted under its OWN provider identity — never the chat provider's.
    const config = resolveAIConfig();
    const { provider: transcriptionProvider } = transcriptionConfig({
      provider: process.env.AI_TRANSCRIPTION_PROVIDER || config.provider,
      transcriptionModel: process.env.AI_TRANSCRIPTION_MODEL,
    });
    // Voice may be disabled independently of chat AI (AI_TRANSCRIPTION_ENABLED
    // =false); unverified Bengali-capable providers stay off until measured.
    if (/^(false|0|no)$/i.test(process.env.AI_TRANSCRIPTION_ENABLED || '')) {
      return NextResponse.json(
        { error: 'Voice transcription is disabled on this deployment. Typed questions remain fully available.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const gate = await consumeAIRequest({
      ip,
      provider: transcriptionProvider,
      limits: { ...config.limits, maxRequestsPerSession: 5, maxRequestsPerIp: 10 },
    });
    if (!gate.allowed) {
      return NextResponse.json({ error: 'Too many transcription requests. Try again later.' }, { status: 429, headers: { 'Retry-After': String(gate.retryAfterSeconds || 3600) } });
    }
    const budget = await consumeBudget({ kind: 'transcription', limits: config.limits, provider: transcriptionProvider });
    if (!budget.allowed) {
      return NextResponse.json({ error: 'Daily transcription budget exhausted.' }, { status: 429, headers: { 'Retry-After': '86400' } });
    }

    const form = await request.formData();
    const file = form.get('audio');
    if (!file || typeof file === 'string') {
      return NextResponse.json({ error: 'An audio recording is required.' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Recording too large — keep it under 30 seconds.' }, { status: 413 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = (file.type || '').split(';')[0];
    if (!audioSignatureOk(mime, bytes)) {
      return NextResponse.json({ error: 'Unsupported audio format or invalid audio data.' }, { status: 400 });
    }

    const started = Date.now();
    const result = await transcribeAudio(bytes, file.name || 'audio.webm', {
      provider: process.env.AI_TRANSCRIPTION_PROVIDER,
      transcriptionModel: process.env.AI_TRANSCRIPTION_MODEL,
    });
    if (!result.available || typeof result.text !== 'string') {
      // Honest unavailable: transcription is disabled/failed — never a fake transcript.
      return NextResponse.json(
        { error: 'Transcription is unavailable on this deployment (' + (result.error || 'unknown') + '). You can still type your question.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const text = result.text.trim();
    if (!text) {
      return NextResponse.json({ error: 'No speech detected in the recording.' }, { status: 400 });
    }
    return NextResponse.json(
      {
        text: text.slice(0, 600),
        provider: result.provider,
        model: result.model,
        durationMs: Date.now() - started,
        notice: 'Review and edit the transcript before sending. Do not include identity numbers.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Transcription failed. You can still type your question.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function GET() {
  // Honest capability status without any provider call.
  const config = resolveAIConfig();
  const { provider, model } = transcriptionConfig({
    provider: process.env.AI_TRANSCRIPTION_PROVIDER || config.provider,
    transcriptionModel: process.env.AI_TRANSCRIPTION_MODEL,
  });
  const available = provider === 'openai' ? Boolean(process.env.OPENAI_API_KEY) : true; // zai availability is probed on use
  const enabled = !/^(false|0|no)$/i.test(process.env.AI_TRANSCRIPTION_ENABLED || '');
  return NextResponse.json(
    {
      provider,
      model,
      configured: available,
      enabled,
      maxSeconds: 30,
      note: 'Audio is sent to the transcription provider BEFORE any text redaction — recordings must stay fictional and non-sensitive.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
