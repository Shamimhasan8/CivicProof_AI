/**
 * Voice gate suite (v2.6.1): the explicit-enable contract, provider
 * resolution, language-honesty distinctions, MIME↔container validation and
 * actual WAV-duration measurement. All deterministic — no provider is ever
 * invoked here; the live benchmark is scripts/eval-voice.mjs (opt-in).
 */
import {
  voiceEnabled,
  resolveTranscriptionConfig,
  TRANSCRIPTION_LANGUAGES,
  TRANSCRIPTION_VERIFIED_LANGUAGES,
  audioSignatureOk,
  wavDurationSeconds,
} from '../../lib/civic/voice/transcribe.mjs';

/** Minimal but structurally valid RIFF/WAVE buffer with a chosen duration. */
function makeWav(durationSeconds) {
  const sampleRate = 8000;
  const bitsPerSample = 16;
  const channels = 1;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const dataBytes = Math.round(durationSeconds * byteRate);
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(bitsPerSample, 32);
  buf.writeUInt16LE(channels, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

export async function run(add) {
  // ── Explicit-enable gate: an UNSET variable must not enable voice. ──
  add('VOX-01', 'voice enable gate', true,
    !voiceEnabled({}) && !voiceEnabled({ AI_TRANSCRIPTION_ENABLED: '' })
      && !voiceEnabled({ AI_TRANSCRIPTION_ENABLED: undefined }),
    'an unset/empty AI_TRANSCRIPTION_ENABLED never enables external transcription');
  add('VOX-02', 'voice enable gate', true,
    ['false', '0', 'no', 'TRUEish', 'random'].every((v) => !voiceEnabled({ AI_TRANSCRIPTION_ENABLED: v })),
    'false/0/no/garbage values never enable voice');
  add('VOX-03', 'voice enable gate', true,
    ['1', 'true', 'yes', 'TRUE', 'Yes', ' true '].every((v) => voiceEnabled({ AI_TRANSCRIPTION_ENABLED: v })),
    'only an explicit 1/true/yes (case-insensitive) enables voice');

  // ── Canonical provider resolution: unknown providers are rejected. ──
  add('VOX-04', 'voice provider resolution', true,
    resolveTranscriptionConfig({ AI_TRANSCRIPTION_PROVIDER: 'openai' }).valid === true,
    'known provider resolves valid');
  add('VOX-05', 'voice provider resolution', true,
    !resolveTranscriptionConfig({ AI_TRANSCRIPTION_PROVIDER: 'elevenlabs' }).valid,
    'an unknown explicit provider is rejected — no silent fallback');
  add('VOX-06', 'voice provider resolution', 'openai',
    resolveTranscriptionConfig({ AI_TRANSCRIPTION_PROVIDER: 'openai' }).provider,
    'explicit provider selection is honored');
  add('VOX-07', 'voice provider resolution', 'zai',
    resolveTranscriptionConfig({}).provider,
    'without credentials or an explicit provider the sandbox provider is selected (never paid by default)');

  // ── Language honesty: supported ≠ configured ≠ empirically verified. ──
  add('VOX-08', 'voice language honesty', true,
    TRANSCRIPTION_LANGUAGES.zai.includes('en') && !TRANSCRIPTION_LANGUAGES.zai.includes('bn'),
    'the sandbox provider supports English only per its measured contract');
  add('VOX-09', 'voice language honesty', true,
    TRANSCRIPTION_VERIFIED_LANGUAGES.zai.includes('en') && !TRANSCRIPTION_VERIFIED_LANGUAGES.zai.includes('bn'),
    'empirically verified languages are a strict subset: Bengali is NOT verified for the sandbox provider');
  add('VOX-10', 'voice language honesty', true,
    Array.isArray(TRANSCRIPTION_VERIFIED_LANGUAGES.openai) && TRANSCRIPTION_VERIFIED_LANGUAGES.openai.length === 0,
    'no language is empirically verified for the openai provider yet (no authorized credentials, no benchmark run)');

  // ── MIME ↔ container validation. ──
  add('VOX-11', 'audio validation', true,
    audioSignatureOk('audio/wav', makeWav(1)) === true,
    'a genuine WAV passes the signature check');
  add('VOX-12', 'audio validation', true,
    audioSignatureOk('audio/wav', Buffer.from('not an audio file at all........')) === false,
    'a text body declared as WAV fails');
  add('VOX-13', 'audio validation', true,
    audioSignatureOk('audio/mpeg', makeWav(1)) === false,
    'a WAV container declared as MP3 fails (signature must match the declaration)');
  add('VOX-14', 'audio validation', true,
    audioSignatureOk('audio/webm', makeWav(1)) === false,
    'a WAV container declared as webm fails');

  // ── Actual WAV duration measured from the RIFF header. ──
  add('VOX-15', 'audio duration validation', true,
    Math.abs(wavDurationSeconds(makeWav(2)) - 2) < 0.01,
    'a 2-second WAV is measured as 2 seconds from the header');
  add('VOX-16', 'audio duration validation', true,
    Math.abs(wavDurationSeconds(makeWav(31)) - 31) < 0.01,
    'a 31-second WAV is measured as 31 seconds (over the 30 s bound)');
  add('VOX-17', 'audio duration validation', null,
    wavDurationSeconds(Buffer.from('RIFF....WAVEjunkjunkjunkjunkjunkjunkjunk')),
    'an unparseable body yields null (unknown ≠ valid)');
  add('VOX-18', 'audio duration validation', null,
    wavDurationSeconds(makeWav(0.001).subarray(0, 20)),
    'a truncated header yields null');

  return { suite: 'voice' };
}
