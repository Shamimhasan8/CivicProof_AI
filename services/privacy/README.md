# CivicProof Privacy Service (Presidio)

Microsoft Presidio–based PII analysis and anonymization with custom
Bangladesh-specific recognizers, packaged as a private authenticated FastAPI
service. The analyzer is **pattern-only**: no NLP model is downloaded and no
external NER/LLM call is ever made — the service never forwards input to a
third party.

## Recognizers

NID (10/13/17 digits, ASCII/Bengali/mixed, with separators), passport numbers
(1–2 letters + 6–8 digits, case-insensitive), birth registration (17 digits),
BD phone numbers, dates of birth (ISO + DMY, Bengali digits), labeled person
names, labeled addresses, emails, URLss, application references. All patterns
run on the ORIGINAL text so offsets map back exactly; Bengali combining marks
are never broken. No checksum algorithm is claimed for any identifier.

## Run locally

```bash
cd services/privacy
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
export PRESIDIO_SERVICE_TOKEN=<a-local-token>
uvicorn app.main:app --port 8080
# or: docker build -t civicproof-privacy . && docker run -e PRESIDIO_SERVICE_TOKEN=... -p 8080:8080 civicproof-privacy
```

`GET /health` (unauthenticated, version only) · `POST /analyze` ·
`POST /anonymize` (both require `Authorization: Bearer $PRESIDIO_SERVICE_TOKEN`).

## Tests

```bash
python -m pytest services/privacy/tests -q
```

## Deployment status (honest)

This service **cannot run on the Vercel production deployment** (Python
service, separate runtime). It is verified locally in this repository; the
Next.js app calls it **only** when `PRESIDIO_SERVICE_URL` is configured, and
reports its status honestly. Without the service, the JavaScript recognizers
(`lib/civic/privacy.mjs`) remain the privacy boundary — Presidio is an
additional defense layer, never the only one, and the absence of detected PII
is never treated as proof that input is anonymous.
