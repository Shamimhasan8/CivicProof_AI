/**
 * Browser-only OCR adapter (lazy-loaded; never imported on the server).
 * Lifecycle contract:
 *  - one shared Tesseract worker, reused across documents (no per-document
 *    cold start), never retaining previous document text;
 *  - overlapping tasks are rejected — one OCR run at a time;
 *  - cancellation via AbortSignal, timeout guard, honest failure surfaces;
 *  - worker termination on session clear releases resources.
 *
 * Tesseract.js loads from a pinned CDN — this is documented, and offline
 * operation is never claimed while language assets must still be downloaded.
 */

export const OCR_CONFIG = Object.freeze({
  tesseractUrl: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  languages: 'eng+ben',
  timeoutMs: 90000,
});

let workerPromise = null;
let activeRun = null;

async function ensureWorker() {
  const w = window;
  if (!w.Tesseract) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = OCR_CONFIG.tesseractUrl;
      script.onload = resolve;
      script.onerror = () => reject(new Error('OCR download unavailable. Try the sample TXT or enter fields manually.'));
      document.head.appendChild(script);
    });
  }
  if (!workerPromise) {
    workerPromise = w.Tesseract.createWorker(OCR_CONFIG.languages).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/**
 * Recognize one image. Rejects if another run is in flight.
 * @param {File|string} input image file or data URL
 * @param {{signal?:AbortSignal, timeoutMs?:number, onProgress?:(p:number)=>void}} [options]
 * @returns {Promise<{text:string, confidence:number|null, words:Array<{text:string,confidence:number}>}>}
 */
export async function recognizeImage(input, options = {}) {
  if (activeRun) throw new Error('An OCR task is already running — wait for it to finish.');
  const worker = await ensureWorker();
  activeRun = { cancelled: false };
  const run = activeRun;
  try {
    const timeoutMs = options.timeoutMs ?? OCR_CONFIG.timeoutMs;
    const timeout = setTimeout(() => { run.cancelled = true; }, timeoutMs);
    options.signal?.addEventListener('abort', () => { run.cancelled = true; }, { once: true });
    const result = await worker.recognize(input);
    clearTimeout(timeout);
    if (run.cancelled) {
      throw new Error(options.signal?.aborted ? 'OCR cancelled.' : 'OCR timed out.');
    }
    const words = Array.isArray(result?.data?.words)
      ? result.data.words.map((w) => ({ text: w.text, confidence: typeof w.confidence === 'number' ? w.confidence : null })).filter((w) => w.text)
      : [];
    return {
      text: result?.data?.text ?? '',
      confidence: typeof result?.data?.confidence === 'number' ? result.data.confidence : null,
      words,
    };
  } finally {
    activeRun = null;
  }
}

/** Terminate the shared worker (session clear). Previous text is not retained anywhere. */
export async function terminateOcr() {
  const promise = workerPromise;
  workerPromise = null;
  activeRun = null;
  if (promise) {
    try { const worker = await promise; await worker.terminate(); } catch { /* already gone */ }
  }
}

/** Test hook: reset module state without terminating (unit tests only). */
export function resetOcrForTest() {
  workerPromise = null;
  activeRun = null;
}
