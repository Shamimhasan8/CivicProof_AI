'use client';

/**
 * Voice input for the assistant (Phase 12.1): microphone recording with an
 * explicit privacy boundary disclosure and consent step, a visible recording
 * indicator, a 30-second limit, stop/cancel, and an EDITABLE transcript the
 * citizen confirms before anything enters the assistant pipeline. Microphone
 * tracks are always stopped (stop, cancel, unmount, route change).
 */
import React, { useEffect, useRef, useState } from 'react';

const MAX_MS = 30000;

export default function VoiceInput({ lang, onConfirm }: { lang: 'en' | 'bn'; onConfirm: (text: string) => void }) {
  const t = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  const [stage, setStage] = useState<'idle' | 'consent' | 'recording' | 'edit'>('idle');
  const [error, setError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const genRef = useRef(0);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  // Cleanup on unmount: microphone off, timers cleared.
  useEffect(() => {
    return () => {
      stopTracks();
      recorderRef.current?.state === 'recording' && recorderRef.current.stop();
    };
  }, []);

  function startRecording() {
    setError('');
    const generation = ++genRef.current;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(t('Voice recording is not supported by this browser.', 'এই ব্রাউজারে ভয়েস রেকর্ডিং সমর্থিত নয়।'));
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (generation !== genRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        recorderRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
        recorder.onstop = () => {
          stopTracks();
          if (generation !== genRef.current) return; // cancelled — discard
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 1200) {
            setStage('idle');
            setError(t('The recording was empty — hold the button a moment longer.', 'রেকর্ডিং খালি — একটু বেশি সময় ধরে রাখুন।'));
            return;
          }
          setBusy(true);
          const form = new FormData();
          form.append('audio', blob, 'question.webm');
          fetch('/api/transcribe', { method: 'POST', body: form })
            .then(async (res) => {
              const data = (await res.json()) as { text?: string; error?: string };
              if (!res.ok || !data.text) throw new Error(data.error || 'Transcription failed.');
              setTranscript(data.text);
              setStage('edit');
            })
            .catch((e) => {
              setError(e instanceof Error ? e.message : 'Transcription failed.');
              setStage('idle');
            })
            .finally(() => setBusy(false));
        };
        recorder.start();
        setStage('recording');
        setElapsed(0);
        timerRef.current = setInterval(() => {
          setElapsed((s) => {
            if (s + 1 >= MAX_MS / 1000) recorder.state === 'recording' && recorder.stop();
            return s + 1;
          });
        }, 1000);
      })
      .catch(() => {
        setError(t('Microphone permission was denied or no microphone is available.', 'মাইক্রোফোনের অনুমতি দেওয়া হয়নি বা মাইক্রোফোন নেই।'));
        setStage('idle');
      });
  }

  function cancel() {
    genRef.current += 1;
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    stopTracks();
    setStage('idle');
    setTranscript('');
    setBusy(false);
  }

  if (stage === 'idle') {
    return (
      <div>
        <button className="button secondary" onClick={() => setStage('consent')} type="button">
          🎙 {t('Ask by voice', 'ভয়েসে জিজ্ঞাসা')}
        </button>
        {error && <p className="microcopy">{error}</p>}
      </div>
    );
  }

  if (stage === 'consent') {
    return (
      <div className="panel">
        <h4>{t('Voice privacy boundary', 'ভয়েসের গোপনীয়তা সীমা')}</h4>
        <p className="microcopy">
          {t(
            'Recording sends your AUDIO to an external transcription service before any redaction can happen. Speak only your question — never identity numbers, addresses or private details. The audio is not stored; the transcript stays editable in your browser before you confirm.',
            'রেকর্ডিং আপনার অডিও বাইরের ট্রান্সক্রিপশন সেবায় পাঠায় — রিড্যাকশনের আগেই। কেবল প্রশ্ন বলুন — পরিচয়ের নম্বর, ঠিকানা বা ব্যক্তিগত তথ্য কখনো নয়। অডিও সংরক্ষিত হয় না; লিখিত রূপ নিশ্চিত করার আগে আপনি সম্পাদনা করতে পারেন।'
          )}
        </p>
        <div className="button-row">
          <button className="button primary" onClick={startRecording}>
            {t('I understand — start recording (max 30s)', 'বুঝেছি — রেকর্ড শুরু (সর্বোচ্চ ৩০ সেকেন্ড)')}
          </button>
          <button className="button secondary" onClick={() => setStage('idle')}>
            {t('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'recording') {
    return (
      <div className="panel">
        <h4>
          ⏺ {t('Recording…', 'রেকর্ড হচ্ছে…')} {elapsed}s / 30s
        </h4>
        <div className="button-row">
          <button className="button primary" onClick={() => recorderRef.current?.state === 'recording' && recorderRef.current.stop()}>
            {t('Stop and transcribe', 'থামিয়ে লেখায় রূপান্তর')}
          </button>
          <button className="button secondary" onClick={cancel}>
            {t('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <h4>{t('Edit the transcript before sending', 'পাঠানোর আগে লেখাটি সংশোধন করুন')}</h4>
      <textarea value={transcript} rows={3} maxLength={600} onChange={(e) => setTranscript(e.target.value)} />
      <p className="microcopy">
        {t('Remove anything sensitive — this text will go through the same privacy redaction as typed questions.', 'সংবেদনশীল কিছু মুছে দিন — এই লেখা টাইপ করা প্রশ্নের মতোই গোপনীয়তা ফিল্টার পাবে।')}
      </p>
      <div className="button-row">
        <button className="button primary" disabled={busy || !transcript.trim()} onClick={() => { onConfirm(transcript.trim()); setStage('idle'); setTranscript(''); }}>
          {t('Use this question', 'এই প্রশ্ন ব্যবহার করুন')}
        </button>
        <button className="button secondary" onClick={cancel}>
          {t('Discard', 'বাতিল করুন')}
        </button>
      </div>
      {busy && <p className="microcopy">{t('Transcribing…', 'লেখায় রূপান্তর হচ্ছে…')}</p>}
      {error && <p className="microcopy">{error}</p>}
    </div>
  );
}
