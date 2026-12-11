"""Service-level tests: auth, endpoints, placeholder anonymization, and the
privacy contract (entity values are never returned by the anonymize endpoint's
text; no mapping is persisted)."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def test_health_open():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert r.json()["nlp_model"] is None


def test_analyze_requires_auth_by_default(monkeypatch):
    monkeypatch.delenv("PRESIDIO_SERVICE_TOKEN", raising=False)
    monkeypatch.delenv("PRESIDIO_ALLOW_UNAUTHENTICATED", raising=False)
    r = client.post("/analyze", json={"text": "NID 1998745612345"})
    assert r.status_code in (401, 503)


def test_analyze_with_token(monkeypatch):
    monkeypatch.setenv("PRESIDIO_SERVICE_TOKEN", "test-token")
    r = client.post(
        "/analyze",
        json={"text": "NID 1998745612345"},
        headers={"Authorization": "Bearer test-token"},
    )
    assert r.status_code == 200
    entities = r.json()["entities"]
    assert any(e["entity_type"] == "NID" for e in entities)
    # Values must NOT be returned by the analyze endpoint (offsets only).
    assert all("value" not in e and "1998745612345" not in str(e) for e in entities)


def test_anonymize_placeholders(monkeypatch):
    monkeypatch.setenv("PRESIDIO_SERVICE_TOKEN", "test-token")
    r = client.post(
        "/anonymize",
        json={"text": "Name: Amina Rahman, NID 1998745612345, dob 1998-04-12"},
        headers={"Authorization": "Bearer test-token"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["replaced"] >= 3
    assert "[NID_REDACTED]" in body["text"]
    assert "[DOB_REDACTED]" in body["text"]
    assert "1998745612345" not in body["text"]
    assert "Amina Rahman" not in body["text"]


def test_anonymize_no_pii_passthrough(monkeypatch):
    monkeypatch.setenv("PRESIDIO_SERVICE_TOKEN", "test-token")
    r = client.post(
        "/anonymize",
        json={"text": "lost passport timeline requirements"},
        headers={"Authorization": "Bearer test-token"},
    )
    assert r.status_code == 200
    assert r.json()["replaced"] == 0
    assert "lost passport timeline" in r.json()["text"]


def test_oversized_text_rejected(monkeypatch):
    monkeypatch.setenv("PRESIDIO_SERVICE_TOKEN", "test-token")
    r = client.post(
        "/anonymize",
        json={"text": "x" * 20000},
        headers={"Authorization": "Bearer test-token"},
    )
    assert r.status_code == 422


def test_wrong_token_rejected(monkeypatch):
    monkeypatch.setenv("PRESIDIO_SERVICE_TOKEN", "test-token")
    r = client.post(
        "/analyze",
        json={"text": "NID 1998745612345"},
        headers={"Authorization": "Bearer wrong"},
    )
    assert r.status_code == 401
