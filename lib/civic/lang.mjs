/**
 * Multilingual query intelligence: Bengali, English, Banglish (Romanized
 * Bengali), and mixed-script text for the Bangladesh passport domain.
 *
 * Principles:
 *  - Raw text is never destroyed. Search normalization is separate from the
 *    identity normalization used by document comparison (engine.normalize);
 *    nothing here is ever applied to a person's name for identity matching.
 *  - Negation words are never removed. "GD লাগবে না" must keep its না.
 *  - Bengali combining marks (vowel signs, virama) stay attached to their
 *    base letters during tokenization, so conjuncts are not split.
 *  - Banglish handling is controlled query EXPANSION via a versioned alias
 *    dictionary: the original query is kept and canonical domain terms are
 *    added, so a misspelled alias can never hide what the user actually wrote.
 */

export const ALIAS_VERSION = '0.1';

/** Negation words that must survive every normalization path. */
export const NEGATION_WORDS = ['না', 'নেই', 'নাই', 'লাগবে না', 'না লাগবে', 'না হলে', 'not', 'without', 'never', 'no longer'];

/**
 * Versioned Bangladesh passport-domain alias dictionary. Each concept maps to
 * canonical terms (what retrieval adds on a match) and known variants
 * (Bengali, English, and common Banglish spellings).
 */
export const ALIASES = {
  nid: {
    canonical: ['nid', 'national id', 'জাতীয় পরিচয়পত্র', 'এনআইডি'],
    variants: ['national identity card', 'জাতীয় পরিচয় পত্র', 'nid card', 'জাতীয় পরিচয়পত্রের কপি', 'nat id', 'জাতীয় পরিচয় পত্রের কপি'],
  },
  brc: {
    canonical: ['brc', 'birth registration', 'জন্ম নিবন্ধন সনদ'],
    variants: ['জন্মনিবন্ধন', 'ডিজিটাল জন্ম নিবন্ধন', 'birth certificate', 'digital birth registration', 'jonmo nibondhon'],
  },
  gd: {
    canonical: ['gd', 'general diary', 'জিডি', 'সাধারণ ডায়েরি'],
    variants: ['general diary report', 'police diary', 'সাধারণ ডায়েরী', 'ডায়েরি', 'জিডি কপি', 'police report'],
  },
  lostPassport: {
    canonical: ['lost passport', 'হারানো পাসপোর্ট'],
    variants: ['passport lost', 'my passport is lost', 'i lost my passport', 'passport harai geche', 'passport hariye geche', 'passport harai gese', 'passport hariye gese', 'amar passport hariye geche', 'amar passport harai gese', 'পাসপোর্ট হারিয়ে গেছে', 'পাসপোর্ট হারাানো', 'পাসপোর্ট হারিয়েছি', 'haraano passport', 'passport harano', 'passport churi hoyeche', 'পাসপোর্ট চুরি'],
  },
  reissue: {
    canonical: ['re-issue', 'রি-ইস্যু', 'পুনরায় ইস্যু'],
    variants: ['reissue', 're issue', 'ri issue', 'passport renewal', 'পুনরায় ইস্যু', 'পাসপোর্ট রিইস্যু', 'passport re issue'],
  },
  nameCorrection: {
    canonical: ['name correction', 'নাম সংশোধন'],
    variants: ['nam correction', 'name change', 'name mismatch', 'nam mile na', 'nam milena', 'নাম পরিবর্তন', 'নাম গড়মিল', 'নামে গড়মিল', 'নাম ঠিক করা', 'nid er nam mile na', 'nam bhul'],
  },
  dobMismatch: {
    canonical: ['dob mismatch', 'জন্মতারিখে ভুল'],
    variants: ['date of birth mismatch', 'dob wrong', 'dob error', 'জন্ম তারিখ ভুল', 'জন্মতারিখে ভুল আছে', 'জন্মতারিখে গড়মিল', 'jonmotarikh bhul', 'jonmo tarikh bhul', 'birthday wrong', 'জন্মতারিখ গড়মিল'],
  },
  informationCorrection: {
    canonical: ['information correction', 'তথ্য সংশোধন'],
    variants: ['correction', 'তথ্য পরিবর্তন', 'তথ্য ঠিক করা', 'information change', 'changed information', 'পরিবর্তিত তথ্য', 'sommohon', 'songshodon'],
  },
  deliveryTimeline: {
    canonical: ['timeline', 'সময়সীমা'],
    variants: ['how long', 'delivery time', 'working days', 'কত দিন', 'কতদিন', 'সময় কত', 'koto din', 'koto din lage', 'delivery koto din', 'when will i get'],
  },
  govEmployeeNoc: {
    canonical: ['noc', 'no objection certificate', 'অনাপত্তিসনদ'],
    variants: ['govt noc', 'government employee noc', 'অনাপত্তি সনদ', 'onapotti sonod', 'no objection', 'govt officer noc'],
  },
  childPhoto: {
    canonical: ['3r photo', '3R সাইজের ছবি'],
    variants: ['child photo', 'photo for child', 'শিশুর ছবি', 'বাচ্চার ছবি', 'bacchar chobi', 'shishur chobi'],
  },
  marriage: {
    canonical: ['marriage certificate', 'বিবাহ সনদ'],
    variants: ['marriage', 'married', 'kabinnama', 'কাবিননামা', 'কাবিন নামা', 'বিবাহিত', 'বৈবাহিক অবস্থা'],
  },
  divorce: {
    canonical: ['divorce certificate', 'বিবাহবিচ্ছেদের সনদ'],
    variants: ['divorce', 'talaq nama', 'তালাকনামা', 'তালাক নামা', 'বিবাহবিচ্ছেদ', 'divorced'],
  },
  adoption: {
    canonical: ['adoption order', 'দত্তক গ্রহণের আদেশ'],
    variants: ['adoption', 'guardianship', 'দত্তক', 'অভিভাবকত্ব', 'dattok', 'obhibhokotto'],
  },
  dualCitizenship: {
    canonical: ['dual citizenship', 'দ্বৈত নাগরিকত্ব'],
    variants: ['dual citizen', 'dwait nagorikotto', 'দ্বৈত নাগরিক'],
  },
  biometrics: {
    canonical: ['biometrics', 'বায়োমেট্রিক'],
    variants: ['fingerprint', 'iris missing', 'ফিঙ্গারপ্রিন্ট', 'আঙুলের ছাপ', 'চোখের আইরিশ', 'finger print missing'],
  },
  addressEvidence: {
    canonical: ['address evidence', 'বর্তমান ঠিকানার প্রমাণ'],
    variants: ['utility bill', 'present address', 'thikana', 'ঠিকানা', 'গ্যাস বিল', 'বিদ্যুৎ বিল'],
  },
  fee: {
    canonical: ['fee', 'ফি'],
    variants: ['fees', 'passport fee', 'cost', 'koto taka', 'কত টাকা', 'payment', 'chalan', 'চালান', 'চালান রশিদ'],
  },
  handwritten: {
    canonical: ['handwritten application', 'হাতে লেখা আবেদন'],
    variants: ['hand written', 'hate lekha', 'হাতে লেখা', 'handwritten form'],
  },
  grievance: {
    canonical: ['অভিযোগ', 'grievance'],
    variants: ['complaint', 'complain', 'অভিযোগ প্রতিকার', 'grs', 'কোথায় অভিযোগ', 'অভিযোগ করা', 'complaint box', 'গুলশান অভিযোগ'],
  },
};

/** Common Banglish function words — used only for language detection. */
const BANGLISH_MARKERS = new Set(['amar','amar','geche','gese','gelo','gelam','gechi','hocche','hoche','hochhe','ache','achhe','nai','lagbe','laga','kore','korechi','korbo','korte','korten','korlam','chai','chaisi','chailam','hobe','hoben','keno','kivabe','kothay','kotha','kono','keu','janina','jani','janbo','dite','diye','niye','jete','ashte','aschi','ase','achen','bana','hoye','hoa','koreche','mile','milena','milenai','milche','guriye','hariye','harai','harano','bhul','thik','kortechi','dorkar','dorkar?','drkor','lagbe na']);

const BENGALI_RE = /[\u0980-\u09FF]/;
const LATIN_RE = /[A-Za-z]/;
const TOKEN_RE = /[\p{L}\p{M}\p{N}]+/gu;

/**
 * @param {string} text
 * @returns {{bengali:number,latin:number,primary:'bn'|'en'|'mixed'|'unknown',mixed:boolean}}
 */
export function detectScript(text) {
  const t = String(text ?? '');
  let bn = 0, latin = 0;
  for (const ch of t) { if (BENGALI_RE.test(ch)) bn++; else if (LATIN_RE.test(ch)) latin++; }
  const total = bn + latin || 1;
  const mixed = bn > 0 && latin > 0;
  const primary = mixed ? 'mixed' : bn / total > 0.2 ? 'bn' : latin > 0 ? 'en' : 'unknown';
  return { bengali: +(bn / total).toFixed(3), latin: +(latin / total).toFixed(3), primary, mixed };
}

/**
 * Language detection: 'bn' | 'en' | 'banglish' | 'mixed'.
 * Banglish = Latin script containing common Romanized Bengali function words.
 * @param {string} text
 */
export function detectLanguage(text) {
  const t = String(text ?? '');
  const script = detectScript(t);
  if (script.mixed) return 'mixed';
  if (script.primary === 'bn') return 'bn';
  if (script.primary === 'en') {
    const tokens = tokenize(t);
    if (!tokens.length) return 'unknown';
    const markers = tokens.filter((w) => BANGLISH_MARKERS.has(w)).length;
    return markers >= 1 && tokens.length >= 2 ? 'banglish' : 'en';
  }
  return 'unknown';
}

/**
 * Unicode-aware search normalization. NOT for identity comparison.
 * NFKC, Bengali numerals to ASCII, zero-width removal, whitespace collapse,
 * case folding. No word is ever removed — negation survives by construction.
 * @param {string} text
 */
export function normalizeForSearch(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[\u0964\u0965]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('en');
}

/**
 * Tokenization that keeps Bengali combining marks with their base letters, so
 * conjuncts like হারিয়ে stay whole. Danda is treated as punctuation.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  return String(text ?? '').normalize('NFKC').match(TOKEN_RE) || [];
}

/**
 * A variant token matches a query token if they are equal, or if the variant
 * token (≥4 chars) is a prefix of a longer query token — Bengali attaches
 * inflectional clitics directly to words (সংশোধন → সংশোধনও, করা → করার),
 * and English adds plurals (passport → passports). The tolerance is one-way:
 * a query word may extend a variant term, never the reverse.
 */
function tokenMatches(variantTok, queryTok) {
  if (variantTok === queryTok) return true;
  return variantTok.length >= 4 && queryTok.length > variantTok.length && queryTok.startsWith(variantTok);
}

/** A variant matches when its tokens appear consecutively, in order, with clitic tolerance. */
function variantPresent(variantTokens, queryTokens, tokenSet) {
  if (variantTokens.length === 1) {
    return [...tokenSet].some((q) => tokenMatches(variantTokens[0], q));
  }
  outer: for (let i = 0; i + variantTokens.length <= queryTokens.length; i++) {
    for (let j = 0; j < variantTokens.length; j++) {
      if (!tokenMatches(variantTokens[j], queryTokens[i + j])) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Controlled query expansion. Returns the raw query, its normalization, its
 * tokens, matched domain concepts, and an expanded token list that ADDS
 * canonical alias terms without removing or replacing anything the user wrote.
 * @param {string} text
 * @returns {{raw:string,normalized:string,tokens:string[],language:string,concepts:{concept:string,matchedVariant:string,addedTerms:string[]}[],expandedTokens:string[]}}
 */
export function expandQuery(text) {
  const raw = String(text ?? '');
  const normalized = normalizeForSearch(raw);
  const tokens = tokenize(normalized);
  const tokenSet = new Set(tokens);
  const concepts = [];
  for (const [concept, entry] of Object.entries(ALIASES)) {
    for (const variant of [...entry.canonical, ...entry.variants]) {
      const vt = tokenize(normalizeForSearch(variant));
      if (vt.length && variantPresent(vt, tokens, tokenSet)) {
        concepts.push({ concept, matchedVariant: variant, addedTerms: [...new Set(entry.canonical)] });
        break;
      }
    }
  }
  const expandedTokens = [...tokens];
  for (const c of concepts) for (const term of c.addedTerms) {
    for (const tk of tokenize(normalizeForSearch(term))) if (!expandedTokens.includes(tk)) expandedTokens.push(tk);
  }
  return { raw, normalized, tokens, language: detectLanguage(raw), concepts, expandedTokens };
}
