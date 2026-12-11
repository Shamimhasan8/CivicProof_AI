"""Recognizer tests: Bangladesh identifiers across Bengali/ASCII/mixed
script, offsets on the original text, lowercase passports, separators, and
domain terms that must NOT be flagged."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.analyzer import analyze  # noqa: E402


def types(text):
    return [e["entity_type"] for e in analyze(text)]


def has(text, entity, value=None):
    for e in analyze(text):
        if e["entity_type"] == entity:
            if value is None or text[e["start"]:e["end"]] == value:
                return True
    return False


def test_ascii_nid():
    assert has("My NID is 1998745612345", "NID", "1998745612345")


def test_bengali_nid_digits():
    assert has("এনআইডি: ১৯৯৮৭৪৫৬১২৩৪৫", "NID")


def test_mixed_script_nid():
    assert has("id 1998৭৪৫৬১২345", "NID")


def test_nid_with_separators():
    assert has("NID: 1998-7456-12345", "NID")


def test_lowercase_passport():
    assert has("passport no: bp1234567", "BD_PASSPORT_NUMBER")


def test_passport_bengali_context():
    assert has("পাসপোর্ট নম্বর AB1234567", "BD_PASSPORT_NUMBER")


def test_bd_phone_intl_and_plain():
    assert has("call +8801712345678", "BD_PHONE_NUMBER", "+8801712345678")
    assert has("ফোন: 01712345678", "BD_PHONE_NUMBER")


def test_dob_bengali_and_iso():
    assert has("জন্মতারিখ: ১৯৯৮-০৪-১২", "DATE_OF_BIRTH")
    assert has("DOB: 1998-04-12", "DATE_OF_BIRTH")


def test_labeled_person_name():
    assert has("Name: Amina Rahman", "PERSON")
    assert has("নাম: আমিনা রহমান", "PERSON")


def test_labeled_address():
    assert has("ঠিকানা: গ্রাম: শিলুক, আটপাড়া, নেত্রকোনা", "BD_ADDRESS")


def test_email_and_url():
    assert has("mail: someone@example.org", "EMAIL")
    assert has("see https://example.com/x", "URL")


def test_domain_terms_not_flagged():
    # Passport-domain words themselves must not be treated as PII.
    assert not has("lost passport re-issue timeline", "BD_PASSPORT_NUMBER")
    assert not has("NID er nam mile na ki korbo", "NID")


def test_short_numbers_not_flagged():
    # 6-digit reference-like numbers are not NID hits by themselves.
    assert not has("invoice 123456 total", "NID")


def test_offsets_map_to_original_text():
    text = "name: Amina Rahman, nid 1998745612345"
    hits = analyze(text)
    assert any(text[e["start"]:e["end"]] == "1998745612345" for e in hits if e["entity_type"] == "NID")


def test_bengali_combining_marks_survive():
    text = "নামঃ আমিনা রহমান জন্ম তারিখ: ১৯৯৮-০৪-১২"
    hits = analyze(text)
    assert any(e["entity_type"] == "PERSON" for e in hits)
    assert any(e["entity_type"] == "DATE_OF_BIRTH" for e in hits)


def test_multiple_entities_one_question():
    text = "Name: Amina Rahman, NID 1998745612345, phone 01712345678, dob 1998-04-12"
    found = types(text)
    for expected in ("PERSON", "NID", "BD_PHONE_NUMBER", "DATE_OF_BIRTH"):
        assert expected in found
