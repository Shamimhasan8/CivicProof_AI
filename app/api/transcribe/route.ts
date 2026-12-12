/**
 * POST /api/transcribe (Phase 12.2; rewritten in the final voice-repair pass)
 * — bounded server-side transcription.
 *
 * One CANONICAL resolved transcription configuration (resolveTranscriptionConfig)
 * governs capability reporting, authorization, rate limiting, budget
 * reservation, the actual provider invocation and verification metadata —
 * the provider identity can never drift between those checks.
 *
 * Controls: explicit consent field; multipart audio only; strict MIME ↔
 * container-signature validation; 1.5 MB bound (≈30 s of speech at demo
 * bitrates); per-IP request window; a SEPARATE daily transcription budget; no
 * audio persistence (in-memory consumption); safe, localized errors. The
 * citizen's privacy boundary is disclosed in the UI BEFORE recording: audio
 * goes to the external provider BEFORE any text redaction can happen.
 */
import { NextRequest, NextResponse } from 'next/server';
import { consumeAIRequest, consumeBudget } from '@/lib/civic/ai/limits.mjs';
import { resolveAIConfig, probeZai } from '@/lib/civic/ai/provider.mjs';
import {
  audioSignatureOk,
  transcribeAudio,
  resolveTranscriptionConfig,
  voiceEnabled,
  wavDurationSeconds,
  TRANSCRIPTION_LANGUAGES,
  TRANSCRIPTION_VERIFIED_LANGUAGES,
  TRANSCRIPTION_OWNER_ACTION,
} from '@/lib/civic/voice/transcribe.mjs';

export const runtime = 'nodejs';
const MAX_BYTES = 1_500_000;
/** Hard server-side duration bound (the UI enforces 30 s; a small transport
 *  slack allowance exists, but the server never trusts the client alone). */
const MAX_DURATION_MS = 31_000;
const MAX_WAV_SECONDS = 30.5;
const FAILURE_TTL_MS = 5 * 60 * 1000;

/** Recorded transcription-provider state (per runtime instance; no secrets). */
type TranscriptionState = { state: 'PROVIDER_UNAVAILABLE' | 'LIVE_VERIFIED' | null; error: string | null; at: number };
let transcriptionState: TranscriptionState = { state: null, error: null, at: 0 };
function recordTranscriptionFailure(error: unknown) {
  transcriptionState = { state: 'PROVIDER_UNAVAILABLE', error: String(error || 'transcription failed').slice(0, 120), at: Date.now() };
}
function transcriptionFailureActive(): boolean {
  return transcriptionState.state === 'PROVIDER_UNAVAILABLE' && Date.now() - transcriptionState.at < FAILURE_TTL_MS;
}
function clearTranscriptionFailure() {
  transcriptionState = { state: 'LIVE_VERIFIED', error: null, at: Date.now() };
}

function transcribeErrorJson(status: number, message: string) {
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  try {
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';

    // 1. EXPLICIT ENABLE GATE (v2.6.1): an unset AI_TRANSCRIPTION_ENABLED
    //    must never enable external transcription — only an explicit
    //    "1|true|yes" value does. Checked before anything else so a
    //    non-opted-in deployment is disabled regardless of configuration.
    if (!voiceEnabled()) {
      return transcribeErrorJson(503, 'Voice transcription is disabled on this deployment (AI_TRANSCRIPTION_ENABLED is not explicitly true). Typed questions remain fully available.');
    }

    // 2. CANONICAL transcription configuration — one resolver for every check.
    const resolved = resolveTranscriptionConfig();
    if (!resolved.valid) {
      return transcribeErrorJson(500, 'Voice transcription is misconfigured on this deployment. Typed questions remain fully available.');
    }
    const transcriptionProvider = String(resolved.provider); // valid ⇒ always set
    const transcriptionModel = String(resolved.model);

    // 3. Credentials/SDK must actually exist before any audio is accepted —
    //    a selected provider string alone is not availability.
    if (transcriptionProvider === 'openai' && !process.env.OPENAI_API_KEY) {
      return transcribeErrorJson(503, 'Voice transcription is not configured on this deployment (missing provider credentials). You can still type your question.');
    }
    if (transcriptionProvider === 'zai' && !(await probeZai())) {
      return transcribeErrorJson(503, 'Voice transcription is not configured on this deployment (transcription provider unavailable on this host). You can still type your question.');
    }

    // 4. Rate limit + budget under the SAME transcription provider identity
    //    (numeric limits stay owner-configurable via the shared AI_* vars).
    const limits = resolveAIConfig().limits;
    const gate = await consumeAIRequest({
      ip,
      provider: transcriptionProvider,
      limits: { ...limits, maxRequestsPerSession: 5, maxRequestsPerIp: 10 },
    });
    if (!gate.allowed) {
      return NextResponse.json(
        { error: 'Too many transcription requests. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(gate.retryAfterSeconds || 3600) } }
      );
    }
    const budget = await consumeBudget({ kind: 'transcription', limits, provider: transcriptionProvider });
    if (!budget.allowed) {
      return NextResponse.json({ error: 'Daily transcription budget exhausted.' }, { status: 429, headers: { 'Retry-After': '86400' } });
    }

    // 5. The privacy boundary is disclosed in the UI BEFORE recording; the
    //    endpoint enforces that explicit consent was given — not just a
    //    client-side button.
    const form = await request.formData();
    const consent = String(form.get('consent') || '').toLowerCase();
    if (consent !== 'true') {
      return transcribeErrorJson(403, 'Voice transcription requires explicit consent to send audio to an external provider.');
    }

    const file = form.get('audio');
    if (!file || typeof file === 'string') {
      return transcribeErrorJson(400, 'An audio recording is required.');
    }
    if (file.size > MAX_BYTES) {
      return transcribeErrorJson(413, 'Recording too large — keep it under 30 seconds.');
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = (file.type || '').split(';')[0].trim();
    if (!audioSignatureOk(mime, bytes)) {
      return transcribeErrorJson(400, 'Unsupported audio format or invalid audio data.');
    }

    // 7. Server-side DURATION validation (v2.6.1): the declared recording
    //    duration is bounded, and WAV containers are measured from the actual
    //    RIFF header — the client's claims are never the only protection.
    const declaredMs = Number(form.get('durationMs'));
    if (Number.isFinite(declaredMs) && declaredMs > MAX_DURATION_MS) {
      return transcribeErrorJson(413, 'Recording too long — keep it under 30 seconds.');
    }
    if (mime === 'audio/wav') {
      const actualSeconds = wavDurationSeconds(bytes);
      if (actualSeconds != null && actualSeconds > MAX_WAV_SECONDS) {
        return transcribeErrorJson(413, 'Recording too long — keep it under 30 seconds.');
      }
    }

    // 6. Actual provider invocation under the same identity.
    const started = Date.now();
    const result = await transcribeAudio(bytes, file.name || 'audio.webm', {
      provider: transcriptionProvider,
      transcriptionModel,
    });
    if (!result.available || typeof result.text !== 'string') {
      recordTranscriptionFailure(result.error);
      // Honest unavailable: transcription failed — never a fake transcript.
      return transcribeErrorJson(503, 'Transcription is unavailable on this deployment right now. You can still type your question.');
    }
    clearTranscriptionFailure();
    const text = result.text.trim();
    if (!text) {
      return transcribeErrorJson(400, 'No speech detected in the recording.');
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
    return transcribeErrorJson(400, 'Transcription failed. You can still type your question.');
  }
}

export async function GET() {
  // Honest capability status without any inference call: an unset variable
  // never enables voice; distinguishes explicitly disabled / missing
  // configuration / configured but unverified / temporarily unavailable,
  // and never claims more languages than evidenced (supported ≠ configured ≠
  // empirically verified).
  const enabled = voiceEnabled();
  if (!enabled) {
    return NextResponse.json(
      {
        state: 'disabled',
        enabled: false,
        reason: 'AI_TRANSCRIPTION_ENABLED is not explicitly true — voice transcription is disabled on this deployment',
        ownerAction: TRANSCRIPTION_OWNER_ACTION,
        maxSeconds: 30,
        consentRequired: true,
        note: 'Audio is sent to the transcription provider BEFORE any text redaction — recordings must stay fictional and non-sensitive.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const resolved = resolveTranscriptionConfig();
  if (!resolved.valid) {
    return NextResponse.json(
      {
        state: 'not-configured',
        enabled: false,
        reason: resolved.reason,
        ownerAction: TRANSCRIPTION_OWNER_ACTION,
        maxSeconds: 30,
        consentRequired: true,
        note: 'Audio is sent to the transcription provider BEFORE any text redaction — recordings must stay fictional and non-sensitive.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const provider: string = String(resolved.provider);
  let state = 'configured-unverified';
  let reason = 'credentials present; no verified transcription call yet';
  if (provider === 'openai') {
    if (!process.env.OPENAI_API_KEY) {
      state = 'not-configured';
      reason = 'OPENAI_API_KEY is not set — voice transcription is unavailable; typed questions remain fully available';
    } else if (transcriptionFailureActive()) {
      state = 'provider-unavailable';
      reason = 'the last transcription attempt failed; retrying is possible';
    }
  } else {
    // zai: probe the sandbox SDK (configuration load only, cached, never inference).
    const ok = await probeZai();
    if (!ok) {
      state = 'not-configured';
      reason = 'sandbox transcription SDK is not present on this host — voice transcription is unavailable; typed questions remain fully available';
    } else if (transcriptionFailureActive()) {
      state = 'provider-unavailable';
      reason = 'the last transcription attempt failed; retrying is possible';
    } else {
      reason = 'host-local demonstration provider; English-only (measured limitation)';
    }
  }
  return NextResponse.json(
    {
      state,
      enabled,
      provider,
      model: resolved.model,
      languages: {
        supported: TRANSCRIPTION_LANGUAGES[provider as 'openai' | 'zai'] || ['en'],
        verified: TRANSCRIPTION_VERIFIED_LANGUAGES[provider as 'openai' | 'zai'] || [],
      },
      maxSeconds: 30,
      consentRequired: true,
      reason,
      ownerAction: state === 'not-configured' ? TRANSCRIPTION_OWNER_ACTION : undefined,
      note: 'Audio is sent to the transcription provider BEFORE any text redaction — recordings must stay fictional and non-sensitive.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
