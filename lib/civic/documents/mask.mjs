/**
 * Masking utilities for sensitive field display. Masking is a display
 * safeguard — not encryption, not authorization. Raw values stay available
 * transiently in the citizen's own session for an explicit, temporary
 * reveal; masked again when the review ends. Raw identifiers are never shown
 * in another user's or any public administrative view.
 */

/** Keep the last `keep` characters; everything before becomes bullets. */
export function maskTail(value, keep = 3) {
  const s = String(value ?? '');
  if (!s) return s;
  const keepChars = Math.min(keep, Math.max(s.length - 3, 0));
  const shown = keepChars > 0 ? s.slice(-keepChars) : '';
  return '•'.repeat(Math.max(s.length - keepChars, 3)) + shown;
}

export function maskNid(value) {
  return maskTail(value, 3);
}

export function maskPassport(value) {
  return maskTail(value, 3);
}

export function maskPhone(value) {
  const s = String(value ?? '').replace(/[^\d+]/g, '');
  const tail = s.length >= 3 ? s.slice(-3) : s;
  return '•'.repeat(Math.max(s.length - 3, 8)) + tail;
}

/** Application reference: keep a short, non-identifying prefix visible. */
export function maskReference(value) {
  const s = String(value ?? '');
  if (s.length <= 6) return '••••';
  return s.slice(0, 2) + '••••' + s.slice(-2);
}

/** Mask every sensitive field of a structured extraction for session persistence. */
export function maskFields(fields) {
  const out = {};
  for (const [key, field] of Object.entries(fields || {})) {
    if (!field) { out[key] = field; continue; }
    out[key] = { ...field, maskedValue: maskTail(field.value, 3), value: undefined };
  }
  return out;
}
