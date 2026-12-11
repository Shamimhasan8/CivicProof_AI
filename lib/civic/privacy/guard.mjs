/**
 * Outbound privacy guard: the LAST boundary before any external inference.
 *
 * Defense in depth (in order):
 *   1. browser-local minimization (structured fields never sent raw)
 *   2. structured field removal (the assistant receives findings, not values)
 *   3. JavaScript recognizers (redactForInference)
 *   4. Presidio detection (when the privacy service is configured)
 *   5. anonymization placeholders
 *   6. THIS guard: outbound payload validation immediately before transmission
 *   7. fail-closed: when PRESIDIO_REQUIRED=true, external inference is
 *      refused unless the privacy service is fully configured (URL AND
 *      token), reachable, schema-valid and its anonymization succeeds.
 *      Missing URL, missing token, network failure, malformed response or
 *      a failed operation all block external inference and the caller
 *      returns a privacy-safe offline response. No silent downgrade.
 *
 * The absence of detected PII is never treated as proof that input is
 * anonymous; the regex scan is a floor, not a ceiling.
 */
import { redactForInference } from '../privacy.mjs';
import { presidioConfigured, presidioAnonymize } from './presidioClient.mjs';

/** Raw-identifier patterns that must never appear in an outbound prompt. */
const RAW_IDENTIFIER = /\b\d{8,17}\b|[০-৯]{8,}|\+?8?8?01[3-9]\d{8}\b|\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/;

export function presidioRequired() {
  return /^(1|true|yes)$/i.test(process.env.PRESIDIO_REQUIRED || '');
}

/**
 * Validate (and, where possible, scrub) the outbound prompt.
 * @param {string} text the text that would be sent to the provider
 * @param {{fetch?:Function}} [transport] test seam for the privacy service
 * @returns {Promise<{allowed:boolean, text:string, scrubbed:boolean, blockedReason?:string, presidioUsed?:boolean}>}
 */
export async function guardOutbound(text, transport) {
  let current = String(text ?? '');
  let scrubbed = false;
  let presidioUsed = false;
  const required = presidioRequired();

  // Fail-closed policy: a required privacy service must be fully configured.
  if (required && !presidioConfigured()) {
    return { allowed: false, text: current, scrubbed, blockedReason: 'privacy-policy: PRESIDIO_REQUIRED is set but the privacy service is not configured (PRESIDIO_SERVICE_URL / PRESIDIO_SERVICE_TOKEN missing); external inference refused.', presidioUsed: false };
  }

  if (presidioConfigured()) {
    const result = await presidioAnonymize(current, transport);
    if (result.available) {
      current = result.text;
      presidioUsed = true;
    } else if (required) {
      // Unreachable service, invalid response schema, or failed operation:
      // the configured policy is never silently downgraded.
      return { allowed: false, text: current, scrubbed, blockedReason: 'privacy-policy: required Presidio service unavailable (' + (result.error || 'unknown') + '); external inference refused.', presidioUsed: false };
    }
  }

  // Final validation — no raw structured identifiers may remain.
  if (RAW_IDENTIFIER.test(current)) {
    const fallback = redactForInference(current);
    if (RAW_IDENTIFIER.test(fallback.redacted)) {
      return { allowed: false, text: current, scrubbed, blockedReason: 'privacy-guard: raw identifiers could not be removed from the outbound payload.', presidioUsed };
    }
    current = fallback.redacted;
    scrubbed = true;
  }
  return { allowed: true, text: current, scrubbed, presidioUsed };
}
