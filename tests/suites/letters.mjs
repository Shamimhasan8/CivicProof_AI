/**
 * Evidence-linked clarification letters: every passage quoted in a letter
 * must exist verbatim in the evidence registry, letters stay bilingual
 * drafts, and nothing is ever sent.
 */
import { makeLetter, evidenceIndex } from '../../lib/civic/engine.mjs';

export function run(add) {
  const evidence = evidenceIndex();
  const letters = [
    ['en', makeLetter({ request: 'Original GD for lost passport', sourceIds: ['SRC-01', 'SRC-02'] })],
    ['bn', makeLetter({ request: 'হারানো পাসপোর্টের জিডি', language: 'bn', sourceIds: ['SRC-02'] })],
  ];

  for (const [lang, letter] of letters) {
    // Every evidence ID quoted in the letter exists in the registry, and the
    // quoted passage text appears verbatim in that record.
    const ids = [...letter.matchAll(/EV-[A-Z]\d{2}/g)].map((m) => m[0]);
    add('LTR-' + lang + '-01', 'clarification letters', true, ids.length > 0,
      'letter cites at least one evidence record');
    const allValid = ids.every((id) => {
      const record = evidence.find((e) => e.evidenceId === id);
      return record && letter.includes(record.originalPassage.slice(0, 140));
    });
    add('LTR-' + lang + '-02', 'clarification letters', true, allValid,
      'every quoted passage is verbatim from a registered evidence record (no invented text)');
    // Source provenance (URL + title) is still attached.
    add('LTR-' + lang + '-03', 'clarification letters', true,
      letter.includes('https://www.epassport.gov.bd/') || letter.includes('https://dip.gov.bd/'),
      'official source URLs are attached');
    // The letter remains an unsent draft.
    add('LTR-' + lang + '-04', 'clarification letters', true,
      letter.includes('Nothing has been sent') || letter.includes('কোথাও পাঠানো হয়নি'),
      'the letter is explicitly marked as an unsent draft');
    // No allegation language — and the explicit non-allegation disclaimer is present.
    add('LTR-' + lang + '-05', 'clarification letters', true,
      !/you are corrupt|bribe|illegal demand|accus(e|ing|ation)(?!.*does not)/i.test(letter) &&
      (letter.includes('does not allege') || letter.includes('অভিযোগ বা বেআইনিতার দাবি নয়')),
      'no allegation language; the non-allegation disclaimer is present');
  }

  // Empty source list keeps the honest fallback text.
  add('LTR-06', 'clarification letters', true,
    makeLetter({ request: 'x', sourceIds: [] }).includes('No specific reference attached.'),
    'no sources attached → honest fallback, no fabricated citations');
}
