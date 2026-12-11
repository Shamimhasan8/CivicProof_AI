/**
 * Server-side client for the Presidio privacy service (services/privacy).
 *
 * The service runs only where explicitly deployed (local demo or a private
 * host) — the public Vercel deployment cannot run it. When
 * PRESIDIO_SERVICE_URL is configured, the assistant pipeline adds it as an
 * additional privacy layer after the JavaScript recognizers. When it is not
 * configured, this client reports unavailable and the JS recognizers remain
 * the boundary — the system never claims Presidio is active just because
 * its code exists.
 *
 * The response schema is validated: a 200 with a malformed body counts as
 * UNAVAILABLE, never as a successful anonymization. Configuration requires
 * BOTH the URL and the bearer token.
 */
const SERVICE_URL = () => process.env.PRESIDIO_SERVICE_URL || '';
const SERVICE_TOKEN = () => process.env.PRESIDIO_SERVICE_TOKEN || '';

export function presidioConfigured() {
  return Boolean(SERVICE_URL() && SERVICE_TOKEN());
}

/** Test seam: the transport can be injected for deterministic unit tests. */
export async function presidioStatus(transport) {
  if (!presidioConfigured()) return { available: false, error: 'not configured' };
  const fetchImpl = transport?.fetch || fetch;
  try {
    const res = await fetchImpl(SERVICE_URL().replace(/\/$/, '') + '/health', {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return { available: false, error: 'HTTP ' + res.status };
    const json = await res.json();
    if (typeof json?.status !== 'string' || json.status !== 'ok') {
      return { available: false, error: 'invalid health response schema' };
    }
    return { available: true, version: typeof json.version === 'string' ? json.version : 'unknown' };
  } catch (err) {
    return { available: false, error: String(err?.message || err).slice(0, 80) };
  }
}

/**
 * Anonymize through the service (bearer-authenticated). The response schema
 * is validated strictly: {text: string, replaced: number}. Anything else is
 * an unavailable service, so callers can fail closed.
 * @param {string} text
 * @param {{fetch?:Function}} [transport] test seam
 * @returns {Promise<{available:boolean, text?:string, replaced?:number, entities?:Array, error?:string}>}
 */
export async function presidioAnonymize(text, transport) {
  if (!presidioConfigured()) return { available: false, error: 'not configured' };
  const fetchImpl = transport?.fetch || fetch;
  try {
    const res = await fetchImpl(SERVICE_URL().replace(/\/$/, '') + '/anonymize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + SERVICE_TOKEN(),
      },
      body: JSON.stringify({ text: String(text ?? '').slice(0, 10000) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { available: false, error: 'HTTP ' + res.status };
    const json = await res.json();
    if (typeof json?.text !== 'string' || typeof json.replaced !== 'number' || !Number.isFinite(json.replaced)) {
      return { available: false, error: 'invalid anonymize response schema' };
    }
    return { available: true, text: json.text, replaced: json.replaced, entities: Array.isArray(json.entities) ? json.entities : [] };
  } catch (err) {
    return { available: false, error: String(err?.message || err).slice(0, 80) };
  }
}
