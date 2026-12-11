/**
 * Server-side transcription providers (Phase 12.2). NEVER imported client-side.
 *
 * Providers:
 *  - "openai" — Whisper-family speech-to-text via the OpenAI-compatible
 *    /audio/transcriptions endpoint. Model: AI_TRANSCRIPTION_MODEL
 *    (default gpt-4o-mini-transcribe — a current model; no retired hardcode).
 *  - "zai" — the sandbox development SDK (zai.audio.asr.create). Host-local
 *    demonstration provider, FREE; MEASURED limitation: Bengali speech is
 *    transcribed as garbled English phonemes by this provider (recorded in
 *    the voice benchmark — never claimed as Bengali-capable).
 *
 * Privacy: audio payloads are processed in memory only — never persisted,
 * never logged. Text redaction happens AFTER transcription on the caller's
 * side; sending audio to the provider cannot be undone, and callers MUST
 * disclose that boundary before recording.
 */

export function transcriptionConfig(config = {}) {
  const provider = config.transcriptionProvider || (config.provider === 'openai' ? 'openai' : 'zai');
  const model = config.transcriptionModel || (provider === 'openai' ? 'gpt-4o-mini-transcribe' : 'zai-asr');
  return { provider, model };
}

/** Allowed audio container signatures — the declared MIME is checked too. */
const ALLOWED_AUDIO = new Set(['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-m4a']);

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

export function audioSignatureOk(mime, bytes) {
  if (!ALLOWED_AUDIO.has(mime)) return false;
  return signatureOfAudio(bytes) !== 'unknown';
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
  // zai (sandbox development SDK — host-local, free; Bengali limitation measured)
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
