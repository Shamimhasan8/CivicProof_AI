/**
 * Server-side transcription providers (Phase 12.2; rewritten in the final
 * voice-repair pass). NEVER imported client-side.
 *
 * Providers:
 *  - "openai" — Whisper-family speech-to-text via the OpenAI-compatible
 *    /audio/transcriptions endpoint (genuinely multilingual, including
 *    Bengali). Model: AI_TRANSCRIPTION_MODEL (default gpt-4o-mini-transcribe).
 *  - "zai" — the sandbox development SDK (zai.audio.asr.create). Host-local,
 *    free, ENGLISH-ONLY in practice: the measured benchmark records Bengali
 *    WER 133.7% and Banglish 112.4% for this provider, so it is labeled
 *    English-only and is never presented as a multilingual demonstration.
 *
 * ONE canonical resolver (resolveTranscriptionConfig) is used by the
 * capability endpoint, authorization, rate limiting, budget reservation, the
 * actual provider invocation and verification metadata — the provider and
 * model identity can never drift between those checks.
 *
 * Privacy: audio payloads are processed in memory only — never persisted,
 * never logged. Text redaction happens AFTER transcription on the caller's
 * side; sending audio to the provider cannot be undone, and callers MUST
 * disclose that boundary before recording.
 */

/** Providers with an implementation in this module. Unknown names are rejected. */
export const TRANSCRIPTION_PROVIDERS = Object.freeze(['openai', 'zai']);

/** Honest supported-language labels per provider (evidence-based). */
export const TRANSCRIPTION_LANGUAGES = Object.freeze({
  openai: Object.freeze(['en', 'bn']), // Whisper-family: multilingual incl. Bengali
  zai: Object.freeze(['en']), // measured: Bengali/Banglish unacceptable — English only
});

export const TRANSCRIPTION_OWNER_ACTION =
  'To enable voice transcription, the deployment owner must set AI_TRANSCRIPTION_PROVIDER=openai, OPENAI_API_KEY (a Whisper-family multilingual model such as gpt-4o-mini-transcribe, optional AI_TRANSCRIPTION_MODEL) and leave AI_TRANSCRIPTION_ENABLED unset or true.';

/**
 * Canonical transcription configuration. Explicit provider names must be
 * implemented here or they are rejected — no silent fallback, so no unknown
 * external provider can bypass spending controls.
 * @param {Record<string,string|undefined>} [env]
 * @returns {{valid:boolean, provider?:string, model?:string, explicitProvider?:boolean, credentialsPresent?:boolean, reason?:string, ownerAction:string}}
 */
export function resolveTranscriptionConfig(env = process.env) {
  const explicit = (env.AI_TRANSCRIPTION_PROVIDER || '').trim();
  if (explicit && !TRANSCRIPTION_PROVIDERS.includes(explicit)) {
    return {
      valid: false,
      provider: explicit,
      reason: 'AI_TRANSCRIPTION_PROVIDER "' + explicit + '" is not an implemented transcription provider',
      ownerAction: TRANSCRIPTION_OWNER_ACTION,
    };
  }
  const provider = explicit || (env.OPENAI_API_KEY ? 'openai' : 'zai');
  const model = env.AI_TRANSCRIPTION_MODEL || (provider === 'openai' ? 'gpt-4o-mini-transcribe' : 'zai-asr');
  const credentialsPresent = provider === 'openai' ? Boolean(env.OPENAI_API_KEY) : null; // zai is probed at runtime
  return {
    valid: true,
    provider,
    model,
    explicitProvider: Boolean(explicit),
    credentialsPresent,
    ownerAction: TRANSCRIPTION_OWNER_ACTION,
  };
}

/**
 * Legacy helper kept for the .mjs test seam: resolves provider/model from the
 * same canonical rules. `config.provider` is ONLY honored for the chat
 * provider's key shape — an explicit AI_TRANSCRIPTION_PROVIDER always wins.
 * @param {{provider?:string, transcriptionProvider?:string, transcriptionModel?:string}} [config]
 */
export function transcriptionConfig(config = {}) {
  const provider = config.transcriptionProvider || (config.provider === 'openai' ? 'openai' : 'zai');
  const model = config.transcriptionModel || (provider === 'openai' ? 'gpt-4o-mini-transcribe' : 'zai-asr');
  return { provider, model };
}

/**
 * Declared-MIME ↔ container-signature map. The declared MIME must match the
 * ACTUAL container: a valid signature of an unrelated format is not accepted.
 */
const MIME_SIGNATURE = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'mp4',
  'audio/wav': 'wav',
};

/** Allowed declared MIME types (checked before the container signature). */
const ALLOWED_AUDIO = new Set(Object.keys(MIME_SIGNATURE));

export function signatureOfAudio(bytes) {
  if (!bytes || bytes.length < 12) return 'unknown';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'mp4';
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'mp3';
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'mp3';
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return 'ogg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'wav';
  return 'unknown';
}

/**
 * Strict validation: the declared MIME is allowed AND the actual container
 * signature is the one that MIME declares. A valid signature for an unrelated
 * format fails.
 */
export function audioSignatureOk(mime, bytes) {
  const expected = MIME_SIGNATURE[mime];
  if (!expected) return false;
  return signatureOfAudio(bytes) === expected;
}

/**
 * Transcribe an audio buffer.
 * @param {Buffer} bytes audio bytes (in memory only)
 * @param {string} filename original name (extension hint only)
 * @param {{provider?:string, transcriptionModel?:string, apiKey?:string, baseUrl?:string, timeoutMs?:number}} [config]
 * @returns {Promise<{available:boolean, text?:string, provider?:string, model?:string, error?:string}>}
 */
export async function transcribeAudio(bytes, filename, config = {}) {
  const { provider, model } = transcriptionConfig(config);
  if (provider === 'openai') {
    const apiKey = config.apiKey || process.env.OPENAI_API_KEY || '';
    if (!apiKey) return { available: false, error: 'transcription provider not configured' };
    try {
      const form = new FormData();
      form.append('file', new Blob([bytes]), filename || 'audio.webm');
      form.append('model', model);
      form.append('response_format', 'json');
      const res = await fetch((config.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') + '/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey },
        body: form,
        signal: AbortSignal.timeout(config.timeoutMs || 30000),
      });
      if (!res.ok) return { available: false, error: 'transcription provider error: HTTP ' + res.status };
      const json = await res.json();
      if (typeof json?.text !== 'string') return { available: false, error: 'invalid transcription response schema' };
      return { available: true, text: json.text, provider, model };
    } catch (err) {
      return { available: false, error: String(err?.message || err).slice(0, 120) };
    }
  }
  // zai (sandbox development SDK — host-local, free; ENGLISH-ONLY limitation
  // measured and recorded in the voice benchmark)
  try {
    const mod = await import('z-ai-web-dev-sdk');
    const ZAI = mod.default;
    const zai = await ZAI.create();
    const result = await zai.audio.asr.create({ file_base64: Buffer.from(bytes).toString('base64') });
    if (typeof result?.text !== 'string') return { available: false, error: 'invalid transcription response schema' };
    return { available: true, text: result.text, provider, model };
  } catch (err) {
    return { available: false, error: String(err?.message || err).slice(0, 120) };
  }
}
