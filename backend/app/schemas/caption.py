from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.core.caption_options import (
    CaptionLanguage,
    SpeakingLanguage,
    resolve_caption_options,
)


class CaptionWord(BaseModel):
    word: str = Field(..., min_length=1)
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    position_x: float | None = None
    position_y: float | None = None
    font_family: str | None = None
    font_weight: int | None = None
    text_size: float | None = None
    color: str | None = None


class CaptionSegment(BaseModel):
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    text: str = Field(..., min_length=1)
    words: list[CaptionWord] = Field(default_factory=list)


class CaptionGenerateRequest(BaseModel):
    method: Literal["direct", "transliterate"] | None = None
    speaking_language: SpeakingLanguage = SpeakingLanguage.URDU
    caption_language: CaptionLanguage | None = None

    @model_validator(mode="after")
    def validate_caption_options(self) -> "CaptionGenerateRequest":
        try:
            resolved_method, resolved_language = resolve_caption_options(
                self.method, self.caption_language
            )
        except ValueError as exc:
            raise ValueError(str(exc)) from exc
        self.method = resolved_method
        self.caption_language = resolved_language
        return self


class CaptionJobResponse(BaseModel):
    job_id: str
    video_id: str
    status: Literal["queued", "processing", "completed", "failed", "cancelled"]
    method: str
    model_name: str
    device: str
    compute_type: str
    attempts: int
    progress: int = Field(..., ge=0, le=100)
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None
    captions: list[CaptionSegment] = Field(default_factory=list)
    error: str | None = None


class CaptionStatusResponse(CaptionJobResponse):
    pass