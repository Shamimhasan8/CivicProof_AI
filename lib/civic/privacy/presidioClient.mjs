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
 */
const SERVICE_URL = () => process.env.PRESIDIO_SERVICE_URL || '';
const SERVICE_TOKEN = () => process.env.PRESIDIO_SERVICE_TOKEN || '';

export function presidioConfigured() {
  return Boolean(SERVICE_URL());
}

/**
 * Health probe (unauthenticated endpoint; version only).
 * @returns {Promise<{available:boolean, version?:string, error?:string}>}
 */
export async function presidioStatus() {
  if (!presidioConfigured()) return { available: false, error: 'not configured' };
  try {
    const res = await fetch(SERVICE_URL().replace(/\/$/, '') + '/health', {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return { available: false, error: 'HTTP ' + res.status };
    const json = await res.json();
    return { available: true, version: json.version };
  } catch (err) {
    return { available: false, error: String(err?.message || err).slice(0, 80) };
  }
}

/**
 * Anonymize through the service (bearer-authenticated).
 * @param {string} text
 * @returns {Promise<{available:boolean, text?:string, replaced?:number, entities?:Array, error?:string}>}
 */
export async function presidioAnonymize(text) {
  if (!presidioConfigured()) return { available: false, error: 'not configured' };
  try {
    const res = await fetch(SERVICE_URL().replace(/\/$/, '') + '/anonymize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(SERVICE_TOKEN() ? { Authorization: 'Bearer ' + SERVICE_TOKEN() } : {}),
      },
      body: JSON.stringify({ text: String(text ?? '').slice(0, 10000) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { available: false, error: 'HTTP ' + res.status };
    const json = await res.json();
    return { available: true, text: json.text, replaced: json.replaced ?? 0, entities: json.entities || [] };
  } catch (err) {
    return { available: false, error: String(err?.message || err).slice(0, 80) };
  }
}
