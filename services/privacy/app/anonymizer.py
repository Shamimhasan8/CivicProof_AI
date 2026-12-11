"""Anonymizer: replaces detected entities with structured placeholders.
Redaction mappings (original value ↔ placeholder) are NEVER persisted or
logged — the caller receives placeholders only.
"""
from presidio_anonymizer import AnonymizerEngine
from presidio_anonymizer.entities import OperatorConfig

from .analyzer import analyze

PLACEHOLDERS = {
    "NID": "[NID_REDACTED]",
    "BD_BIRTH_REGISTRATION": "[BRC_REDACTED]",
    "BD_PASSPORT_NUMBER": "[PASSPORT_REDACTED]",
    "BD_PHONE_NUMBER": "[PHONE_REDACTED]",
    "DATE_OF_BIRTH": "[DOB_REDACTED]",
    "BD_ADDRESS": "[ADDRESS_REDACTED]",
    "PERSON": "[PERSON_1]",
    "EMAIL": "[EMAIL_REDACTED]",
    "URL": "[URL_REDACTED]",
    "APPLICATION_REFERENCE": "[REF_REDACTED]",
}


def anonymize(text: str, threshold: float = 0.35):
    """Analyze then replace hits with placeholders. Returns the redacted text,
    the entity list (type + offsets, no values), and the placeholder count."""
    entities = analyze(text, threshold)
    if not entities:
        return {"text": text, "entities": [], "replaced": 0}
    engine = AnonymizerEngine()
    operators = {
        etype: OperatorConfig("replace", {"new_value": placeholder})
        for etype, placeholder in PLACEHOLDERS.items()
    }
    from presidio_anonymizer.entities import RecognizerResult

    results = engine.anonymize(
        text=text,
        analyzer_results=[
            RecognizerResult(
                entity_type=e["entity_type"], start=e["start"], end=e["end"], score=e["score"]
            )
            for e in entities
        ],
        operators=operators,
    )
    return {"text": results.text, "entities": entities, "replaced": len(results.items)}
