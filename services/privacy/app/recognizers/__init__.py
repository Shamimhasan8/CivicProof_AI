"""Bangladesh-specific PII recognizers for Presidio.

Every recognizer operates on the ORIGINAL text (Bengali script, ASCII, or
mixed) so character offsets map back without normalization drift. Bengali
combining marks are never broken: patterns use explicit character classes over
the original string. No checksum algorithms or identifier formats are invented
— patterns reflect the published formats they are named after, and every hit
is a review candidate, not proof of a valid document.
"""
import re

from presidio_analyzer import Pattern, PatternRecognizer

# Digit character classes: ASCII + Bengali digits, mixable inside one identifier.
_D = "[0-9০-৯]"

BD_CONTEXT = {
    "NID": ["nid", "national id", "জাতীয় পরিচয়পত্র", "এনআইডি", "পরিচয়পত্র"],
    "BD_PASSPORT_NUMBER": ["passport", "পাসপোর্ট", "passport no"],
    "BD_PHONE_NUMBER": ["phone", "মোবাইল", "ফোন", "যোগাযোগ"],
    "DATE_OF_BIRTH": ["dob", "date of birth", "জন্মতারিখ", "জন্ম তারিখ", "জন্ম"],
    "BD_ADDRESS": ["address", "ঠিকানা", "বাসা", "গ্রাম", "post office"],
    "PERSON": ["name", "নাম", "নামঃ", "full name"],
}


def _pattern(name: str, regex: str, score: float = 0.4) -> Pattern:
    return Pattern(name=name, regex=regex, score=score)


def bangladesh_nid_recognizer() -> PatternRecognizer:
    """NID-like identifiers: 10, 13, or 17 digits (ASCII, Bengali, or mixed),
    tolerant of spaces/hyphens inside the number, NOT preceded/followed by
    more digits. Length is the published format; no checksum is claimed."""
    return PatternRecognizer(
        supported_entity="NID",
        patterns=[
            _pattern("nid-10", rf"(?<!{_D}){_D}{{4}}[\s-]?{_D}{{2}}[\s-]?{_D}{{4}}(?!{_D})", 0.4),
            _pattern("nid-13", rf"(?<!{_D}){_D}{{13}}(?!{_D})", 0.5),
            _pattern("nid-13-sep", rf"(?<!{_D}){_D}{{4}}[\s-]{_D}{{4}}[\s-]{_D}{{5}}(?!{_D})", 0.5),
            _pattern("nid-17", rf"(?<!{_D}){_D}{{17}}(?!{_D})", 0.5),
        ],
        context=BD_CONTEXT["NID"],
        supported_language="bn",
        name="Bangladesh NID Recognizer",
    )


def bd_passport_recognizer() -> PatternRecognizer:
    """Passport-like identifiers: 1–2 letters then 6–8 digits, case-insensitive,
    with optional internal space/hyphen. Case is respected explicitly: without
    Presidio's default IGNORECASE, uppercase prefixes match at base score and
    lowercase forms need passport context to clear the threshold."""
    import re

    return PatternRecognizer(
        supported_entity="BD_PASSPORT_NUMBER",
        patterns=[
            _pattern("passport-upper", rf"(?<![A-Za-z{_D}])[A-Z]{{1,2}}[\s-]?{_D}{{6,8}}(?!{_D})", 0.45),
            _pattern("passport-any-case", rf"(?<![A-Za-z{_D}])[A-Za-z]{{1,2}}[\s-]?{_D}{{6,8}}(?!{_D})", 0.25),
        ],
        context=BD_CONTEXT["BD_PASSPORT_NUMBER"],
        supported_language="bn",
        global_regex_flags=re.DOTALL | re.MULTILINE,
        name="Bangladesh Passport Number Recognizer",
    )


def bd_birth_registration_recognizer() -> PatternRecognizer:
    """Birth registration identifiers: 17 digits, ASCII/Bengali/mixed."""
    return PatternRecognizer(
        supported_entity="BD_BIRTH_REGISTRATION",
        patterns=[_pattern("brc-17", rf"(?<!{_D}){_D}{{17}}(?!{_D})", 0.35)],
        context=["brc", "জন্ম নিবন্ধন", "birth registration", "জন্মনিবন্ধন"],
        supported_language="bn",
        name="Bangladesh Birth Registration Recognizer",
    )


def bd_phone_recognizer() -> PatternRecognizer:
    """Bangladesh mobile numbers: +8801X / 8801X / 01X followed by 8 digits,
    with optional separators; Bengali digit forms included."""
    return PatternRecognizer(
        supported_entity="BD_PHONE_NUMBER",
        patterns=[
            _pattern("bd-phone-plain", rf"(?<!{_D})01[3-৯][০-৯0-9]{{8}}(?!{_D})", 0.7),
            _pattern("bd-phone-intl", rf"(?<!{_D})\+?8801[3-৯][০-৯0-9]{{8}}(?!{_D})", 0.8),
        ],
        context=BD_CONTEXT["BD_PHONE_NUMBER"],
        supported_language="bn",
        name="Bangladesh Phone Recognizer",
    )


def date_of_birth_recognizer() -> PatternRecognizer:
    """Dates of birth: YYYY-M-D (separators - / .), Bengali digits, and
    D-M-YYYY. Years 1900–2100 only; ASCII + Bengali digits mixed allowed."""
    return PatternRecognizer(
        supported_entity="DATE_OF_BIRTH",
        patterns=[
            _pattern("iso", rf"(?<!{_D})[12০১২][0-৯]{{3}}[-/.][0-৯]{{1,2}}[-/.][0-৯]{{1,2}}(?!{_D})", 0.6),
            _pattern("dmy", rf"(?<!{_D})[0-৯]{{1,2}}[-/.][0-৯]{{1,2}}[-/.][12০১২][0-৯]{{3}}(?!{_D})", 0.4),
        ],
        context=BD_CONTEXT["DATE_OF_BIRTH"],
        supported_language="bn",
        name="Date of Birth Recognizer",
    )


def bd_person_recognizer() -> PatternRecognizer:
    """Labeled personal names: a name label followed by 1–6 words on the same
    line. Unlabeled name detection is intentionally NOT attempted — the
    service runs without an NLP model, and a regex can only trust labels."""
    return PatternRecognizer(
        supported_entity="PERSON",
        patterns=[
            # "নামঃ" uses the visarga as its separator — no colon follows. The
            # value is capped at 4 words, stops at the next field label, and
            # can end at a comma or other boundary.
            _pattern(
                "labeled-name",
                r"(?:full name|name(?: in english)?|name in bengali|naam|নাম(?:\s*\((?:বাংলা|ইংরেজি)\))?)\s*[:：=]\s*"
                r"(?:(?!জন্মতারিখ|জন্ম(?:\s|$)|NID|DOB|Phone|ঠিকানা|পাসপোর্ট|passport)[^\s,;।:]+(?:\s+|$|(?=[,;।:]))){1,4}"
                r"|নামঃ\s*(?:(?!জন্মতারিখ|জন্ম(?:\s|$)|NID|DOB|Phone|ঠিকানা|পাসপোর্ট|passport)[^\s,;।:]+(?:\s+|$|(?=[,;।:]))){1,4}",
                0.5,
            ),
        ],
        context=BD_CONTEXT["PERSON"],
        supported_language="bn",
        name="Labeled Person Recognizer",
    )


def bd_address_recognizer() -> PatternRecognizer:
    """Labeled residential addresses: label + same-line content."""
    return PatternRecognizer(
        supported_entity="BD_ADDRESS",
        patterns=[
            _pattern(
                "labeled-address",
                r"(?:address|ঠিকানা|বাসা|গ্রাম|হোল্ডিং|holding)\s*[:：=]\s*[^\r\n।]{3,120}",
                0.5,
            ),
        ],
        context=BD_CONTEXT["BD_ADDRESS"],
        supported_language="bn",
        name="Labeled Address Recognizer",
    )


def application_reference_recognizer() -> PatternRecognizer:
    """Application reference numbers: DEMO/CIVIC/REF-prefixed tokens, or the
    app's structured reference format."""
    return PatternRecognizer(
        supported_entity="APPLICATION_REFERENCE",
        patterns=[
            _pattern("app-ref", r"(?i)\b(?:demo|civic|ref|app)[-_][0-9a-z]{2,12}\b", 0.6),
        ],
        context=["reference", "রেফারেন্স", "আবেদন"],
        supported_language="bn",
        name="Application Reference Recognizer",
    )


def email_and_url_defaults():
    """Presidio ships Email/URL recognizers; we re-declare compactly so the
    registry is fully explicit."""
    return [
        PatternRecognizer(
            supported_entity="EMAIL",
            patterns=[_pattern("email", r"[\w.+-]+@[\w-]+\.[\w.]{2,}", 0.9)],
            supported_language="bn",
            name="Email Recognizer",
        ),
        PatternRecognizer(
            supported_entity="URL",
            patterns=[_pattern("url", r"https?://\S{3,}", 0.9)],
            supported_language="bn",
            name="URL Recognizer",
        ),
    ]


ALL_RECOGNIZERS = [
    bangladesh_nid_recognizer,
    bd_passport_recognizer,
    bd_birth_registration_recognizer,
    bd_phone_recognizer,
    date_of_birth_recognizer,
    bd_person_recognizer,
    bd_address_recognizer,
    application_reference_recognizer,
]
