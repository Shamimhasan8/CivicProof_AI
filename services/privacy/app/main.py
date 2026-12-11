"""CivicProof privacy service (Microsoft Presidio + Bangladesh recognizers).

Private, authenticated-by-default FastAPI service. It runs inside an
authorized trust boundary (local demo environment or a private deployment);
the public Vercel deployment does NOT host this service — the JavaScript
recognizers remain the boundary there, and the application reports the
service status honestly instead of claiming it is active.

Endpoints require `Authorization: Bearer $PRESIDIO_SERVICE_TOKEN` unless
PRESIDIO_SERVICE_TOKEN is unset AND PRESIDIO_ALLOW_UNAUTHENTICED=1
(demo only). Nothing is logged; no redaction mapping is ever persisted.
"""
import os

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .analyzer import SERVICE_VERSION, analyze
from .anonymizer import anonymize
from .schemas import AnalyzeRequest, AnalyzeResponse, AnonymizeRequest, AnonymizeResponse

app = FastAPI(title="CivicProof Privacy Service", version=SERVICE_VERSION)
_bearer = HTTPBearer(auto_error=False)


def require_token(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer),
) -> None:
    token = os.environ.get("PRESIDIO_SERVICE_TOKEN")
    if token is None and os.environ.get("PRESIDIO_ALLOW_UNAUTHENTICATED") == "1":
        return
    if token is None:
        raise HTTPException(status_code=503, detail="Service token not configured")
    if credentials is None or credentials.credentials != token:
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
def health():
    """No auth: reports only the service version. No data, no inference."""
    return {"status": "ok", "version": SERVICE_VERSION, "nlp_model": None}


@app.post("/analyze", response_model=AnalyzeResponse, dependencies=[Depends(require_token)])
def analyze_endpoint(request: AnalyzeRequest):
    hits = analyze(request.text, request.threshold)
    return AnalyzeResponse(
        entities=[{"entity_type": e["entity_type"], "start": e["start"], "end": e["end"], "score": e["score"]} for e in hits],
        version=SERVICE_VERSION,
    )


@app.post("/anonymize", response_model=AnonymizeResponse, dependencies=[Depends(require_token)])
def anonymize_endpoint(request: AnonymizeRequest):
    result = anonymize(request.text, request.threshold)
    return AnonymizeResponse(text=result["text"], replaced=result["replaced"], version=SERVICE_VERSION)
