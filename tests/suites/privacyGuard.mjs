/**
 * Privacy guard suite: outbound payload validation, fail-closed Presidio
 * policy, defense-in-depth ordering, and the honest-status contract.
 */
import { guardOutbound, presidioRequired } from '../../lib/civic/privacy/guard.mjs';
import { presidioConfigured, presidioStatus } from '../../lib/civic/privacy/presidioClient.mjs';
import { redactForInference } from '../../lib/civic/privacy.mjs';

export async function run(add) {
  // Clean text passes and is unmodified.
  const clean = await guardOutbound('What documents are needed for a lost passport?');
  add('PRV-01', 'outbound privacy guard', true, clean.allowed && !clean.scrubbed && !clean.presidioUsed,
    'clean text passes unmodified (no service configured)');

  // Raw identifiers in the outbound prompt are scrubbed or blocked.
  const dirty = await guardOutbound('My number is 1998745612345 and dob 1998-04-12');
  add('PRV-02', 'outbound privacy guard', true,
    dirty.allowed && dirty.scrubbed && !/1998745612345|1998-04-12/.test(dirty.text),
    'raw identifiers scrubbed from the outbound payload before transmission');

  // Fail-closed: PRESIDIO_REQUIRED + unreachable service blocks external inference.
  process.env.PRESIDIO_SERVICE_URL = 'http://127.0.0.1:9/api'; // nothing listens here
  process.env.PRESIDIO_REQUIRED = 'true';
  const blocked = await guardOutbound('some question with NID 1998745612345');
  add('PRV-03', 'outbound privacy guard', true,
    !blocked.allowed && /privacy-policy/.test(blocked.blockedReason || ''),
    'required-but-unavailable Presidio blocks external inference (fail-closed, no silent downgrade)');
  add('PRV-04', 'outbound privacy guard', true, presidioRequired(),
    'PRESIDIO_REQUIRED policy flag is read');
  delete process.env.PRESIDIO_REQUIRED;
  delete process.env.PRESIDIO_SERVICE_URL;

  // Without a configured service, the client reports unavailable honestly.
  add('PRV-05', 'presidio status contract', true, !presidioConfigured(),
    'Presidio never reported active without configuration');
  const status = await presidioStatus();
  add('PRV-06', 'presidio status contract', true, status.available === false,
    'unconfigured service probes report unavailable — code existence never implies deployment');

  // Defense in depth ordering: JS recognizers still run independently.
  const redacted = redactForInference('name: Amina Rahman, nid 1998745612345, phone +8801712345678');
  add('PRV-07', 'outbound privacy guard', true,
    redacted.counts.NAME >= 1 && redacted.counts.ID >= 1 && redacted.counts.PHONE >= 1,
    'layer 3 (JS recognizers) remains an independent boundary');
}
