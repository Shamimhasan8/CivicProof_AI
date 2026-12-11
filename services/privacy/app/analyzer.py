"""Analyzer: runs the custom Bangladesh recognizers directly — a
pattern-only core with NO NLP model, no spaCy, no network, no external NER.
Presidio's PatternRecognizer instances provide the patterns; a small
deterministic loop applies them, boosts scores when context labels are
nearby, and resolves overlaps. Scores are review signals, never proof of
valid PII — and the absence of a hit is never proof that input is anonymous.
"""
from functools import lru_cache

from .recognizers import ALL_RECOGNIZERS, email_and_url_defaults

SERVICE_VERSION = "1.0.0"
CONTEXT_WINDOW = 60
CONTEXT_BOOST = 0.2
MAX_SCORE = 0.95


@lru_cache(maxsize=1)
def _recognizers():
    return [factory() for factory in ALL_RECOGNIZERS] + email_and_url_defaults()


def analyze(text: str, threshold: float = 0.35):
    """Return entity hits on the original text (offsets are exact)."""
    if not text:
        return []
    hits = []
    for recognizer in _recognizers():
        try:
            results = recognizer.analyze(text=text, entities=None, nlp_artifacts=None) or []
        except Exception:
            continue
        context_terms = [str(c).lower() for c in (getattr(recognizer, "context", None) or [])]
        for r in results:
            score = float(r.score)
            window_start = max(0, r.start - CONTEXT_WINDOW)
            window = text[window_start:r.start].lower()
            if context_terms and any(c in window for c in context_terms):
                score = min(MAX_SCORE, score + CONTEXT_BOOST)
            if score >= threshold:
                hits.append(
                    {
                        "entity_type": r.entity_type,
                        "start": int(r.start),
                        "end": int(r.end),
                        "score": round(score, 3),
                    }
                )
    # Overlap resolution: keep the highest-scoring hit, then non-overlapping rest.
    hits.sort(key=lambda h: (-h["score"], h["start"]))
    kept = []
    for hit in hits:
        if all(hit["end"] <= k["start"] or hit["start"] >= k["end"] for k in kept):
            kept.append(hit)
    kept.sort(key=lambda h: h["start"])
    return [{**h, "value": text[h["start"]:h["end"]]} for h in kept]
