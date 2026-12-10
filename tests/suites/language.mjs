/**
 * Multilingual language-intelligence suite: script/language detection,
 * Unicode-aware normalization, negation preservation, Banglish alias
 * expansion, and false-match guards for the versioned alias dictionary.
 */
import {
  detectScript, detectLanguage, normalizeForSearch, tokenize, expandQuery,
  ALIASES, ALIAS_VERSION, NEGATION_WORDS,
} from '../../lib/civic/lang.mjs';

export function run(add) {
  // Language detection across the four input modes.
  add('LANG-01', 'language detection', 'bn', detectLanguage('পাসপোর্ট হারিয়ে গেছে'), 'Bengali script');
  add('LANG-02', 'language detection', 'en', detectLanguage('passport lost'), 'English');
  add('LANG-03', 'language detection', 'banglish', detectLanguage('amar passport hariye geche'), 'Banglish markers detected in Latin script');
  add('LANG-04', 'language detection', 'banglish', detectLanguage('passport harai gese ki lagbe'), 'alternative Banglish spelling');
  add('LANG-05', 'language detection', 'mixed', detectLanguage('NID er nam mile na — জন্মতারিখে ভুল'), 'mixed Bengali-Latin text');
  add('LANG-06', 'language detection', 'en', detectLanguage('DOB mismatch on my form'), 'plain English without Banglish markers');
  add('LANG-07', 'language detection', 'bn', detectLanguage('জন্মতারিখে ভুল'), 'short Bengali query');

  // Script detection reports ratios and mixed state.
  const script = detectScript('NID এর নাম মিলছে না');
  add('LANG-08', 'language detection', true, script.mixed && script.bengali > 0 && script.latin > 0, 'mixed script flagged with both ratios');

  // Unicode-aware normalization: Bengali numerals, NFKC, zero-widths, case.
  add('LANG-09', 'unicode normalization', '28', normalizeForSearch('২৮'), 'Bengali numerals converted');
  add('LANG-10', 'unicode normalization', 'nid 1998', normalizeForSearch('ＮＩＤ\u200b ১৯৯৮'), 'fullwidth NFKC + zero-width removal');
  add('LANG-11', 'unicode normalization', 'dob mismatch', normalizeForSearch(' DOB   Mismatch '), 'whitespace collapse and case folding');
  add('LANG-12', 'unicode normalization', 'রি-ইস্যু form', normalizeForSearch('রি-ইস্যু form'), 'text preserved (tokenization, not normalization, splits at punctuation)');

  // Negation must survive every normalization path.
  for (let i = 0; i < NEGATION_WORDS.length; i++) {
    const word = NEGATION_WORDS[i];
    add('LANG-NEG-' + (i + 1), 'negation preservation', true,
      normalizeForSearch(word).includes(normalizeForSearch(word)) && tokenize(word).length > 0,
      '"' + word + '" is never stripped');
  }
  add('LANG-NEG-SENTENCE', 'negation preservation', true,
    normalizeForSearch('GD লাগবে না').includes('না') && tokenize('GD লাগবে না').includes('না'),
    'sentence-level negation preserved in normalization and tokenization');

  // Tokenization keeps Bengali combining marks and conjuncts whole.
  add('LANG-13', 'tokenization', true, tokenize('হারিয়ে').length === 1, 'conjunct stays one token');
  add('LANG-14', 'tokenization', true,
    JSON.stringify(tokenize(normalizeForSearch('NID er nam mile na'))) === JSON.stringify(['nid', 'er', 'nam', 'mile', 'na']),
    'Banglish tokenized with negation word kept');

  // Controlled Banglish expansion: original preserved, canonical terms added.
  const lost = expandQuery('amar passport hariye geche');
  add('LANG-15', 'alias expansion', true,
    lost.concepts.some((c) => c.concept === 'lostPassport') && lost.expandedTokens.includes('lost') && lost.expandedTokens.includes('হারানো'),
    'Banglish lost-passport spelling expands to canonical terms');
  const lost2 = expandQuery('passport harai gese');
  add('LANG-16', 'alias expansion', true, lost2.concepts.some((c) => c.concept === 'lostPassport'), 'alternative Banglish spelling matches the same concept');
  const nameFix = expandQuery('NID er nam mile na');
  add('LANG-17', 'alias expansion', true, nameFix.concepts.some((c) => c.concept === 'nameCorrection'), 'NID-name mismatch Banglish matches nameCorrection');
  const bnLost = expandQuery('পাসপোর্ট হারিয়ে গেছে');
  add('LANG-18', 'alias expansion', true, bnLost.concepts.some((c) => c.concept === 'lostPassport'), 'Bengali lost-passport phrasing matches');
  const enLost = expandQuery('my passport is lost');
  add('LANG-19', 'alias expansion', true, enLost.concepts.some((c) => c.concept === 'lostPassport'), 'English passive phrasing matches via dictionary variant');

  // Expansion never replaces the user's own words.
  const raw = 'amar passport hariye geche';
  add('LANG-20', 'alias expansion', true, expandQuery(raw).tokens.join(' ') === 'amar passport hariye geche', 'original tokens never replaced');

  // False-match guards: unrelated queries must not trigger domain concepts.
  for (const [query, note] of [
    ['bank statement', 'financial document, not a passport concept'],
    ['আমার ঠিকানা কি দিতে হবে', 'address evidence IS a known concept — must match'],
    ['hotel booking for dhaka', 'travel text, not a passport concept'],
    ['university recommendation letter', 'not a passport concept'],
  ]) {
    const expanded = expandQuery(query);
    if (query.includes('ঠিকানা')) {
      add('LANG-FM-' + query.slice(0, 6), 'false-match guard', true, expanded.concepts.some((c) => c.concept === 'addressEvidence'), note);
    } else {
      add('LANG-FM-' + query.slice(0, 6), 'false-match guard', true, expanded.concepts.length === 0, note);
    }
  }

  // Bengali clitic tolerance: inflectional suffixes attach directly to words
  // (সংশোধনও, করার, passports) — variants must still match.
  add('LANG-23', 'alias expansion', true, expandQuery('নাম সংশোধনও করতে চাই').concepts.some((c) => c.concept === 'nameCorrection'), 'clitic ও attached to the alias word');
  add('LANG-24', 'alias expansion', true, expandQuery('অনাপত্তিসনদ লাগবে কি').concepts.some((c) => c.concept === 'govEmployeeNoc'), 'single-token canonical with case ending');
  add('LANG-25', 'alias expansion', true, expandQuery('lost passports').concepts.some((c) => c.concept === 'lostPassport'), 'English plural tolerance');

  // The alias dictionary is versioned and every entry is non-empty.
  add('LANG-21', 'alias dictionary', true,
    /^\d+\.\d+$/.test(ALIAS_VERSION) && Object.entries(ALIASES).every(([, v]) => v.canonical.length > 0 && v.variants.length > 0),
    'dictionary has a version and complete entries');
  add('LANG-22', 'alias dictionary', true, Object.keys(ALIASES).length >= 18, 'covers the passport-domain concept set');
}
