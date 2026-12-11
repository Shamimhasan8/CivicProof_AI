"""Pydantic schemas for the privacy service."""
from pydantic import BaseModel, Field


class AnalyzeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=10000)
    threshold: float = Field(0.35, ge=0.0, le=1.0)


class EntityHit(BaseModel):
    entity_type: str
    start: int
    end: int
    score: float


class AnalyzeResponse(BaseModel):
    entities: list[EntityHit]
    version: str


class AnonymizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=10000)
    threshold: float = Field(0.35, ge=0.0, le=1.0)


class AnonymizeResponse(BaseModel):
    text: str
    replaced: int
    version: str
