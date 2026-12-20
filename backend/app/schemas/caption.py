from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

CaptionTransition = Literal[
    "None",
    "Cut",
    "Fade",
    "Pop",
    "Zoom",
    "Focus",
    "Scale",
    "Slide L/R",
    "Slide U/D",
    "Bounce",
    "Word Pop",
]

from app.core.caption_options import (
    CaptionLanguage,
    SpeakingLanguage,
    resolve_caption_options,
)


class CaptionWord(BaseModel):
    id: str | None = None
    word: str = Field(..., min_length=1)
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    position_x: float | None = None
    position_y: float | None = None
    font_family: str | None = None
    font_weight: int | None = None
    text_size: float | None = None
    color: str | None = None
    font_asset_id: UUID | None = None
    line_break_before: bool = False
    line_break_after: bool = False


class CaptionSegment(BaseModel):
    id: str | None = None
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    text: str = Field(..., min_length=1)
    roman_text: str | None = Field(None, min_length=1, max_length=4000)
    urdu_text: str | None = Field(None, min_length=1, max_length=4000)
    emphasis: str | None = Field(None, min_length=1, max_length=200)
    enriched_from: str | None = Field(None, min_length=1, max_length=4000)
    emphasis_source: Literal["auto", "user"] | None = None
    emphasis_removed: bool = False
    emphasis_anchor_word_id: str | None = Field(None, min_length=1, max_length=128)
    emphasis_anchor_time: float | None = Field(None, ge=0, allow_inf_nan=False)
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
    model_name: str = "nova-2"
    device: str = "cloud_api"
    compute_type: str = "api"
    attempts: int
    progress: int = Field(..., ge=0, le=100)
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None
    captions: list[CaptionSegment] = Field(default_factory=list)
    # 0 / False  -> captions are the immutable AI transcript.
    # >=1 / True -> captions are the user's edited timeline; send `captions_version`
    #               back as `version` when saving (optimistic locking).
    captions_version: int = Field(0, ge=0)
    captions_edited: bool = False
    error: str | None = None


class CaptionStatusResponse(CaptionJobResponse):
    pass


# ==========================================
# CAPTION TIMELINE EDIT SCHEMAS
# (user-edited caption timing / text / add / delete)
# ==========================================

TIMELINE_MAX_SEGMENTS = 2000
TIMELINE_MAX_WORDS_PER_SEGMENT = 500
TIMELINE_MAX_TOTAL_WORDS = 20000
TIMELINE_MAX_TEXT_CHARS = 4000
TIMELINE_MAX_WORD_CHARS = 200
# Float / rounding slack when checking that words sit inside their caption.
TIMELINE_TIME_TOLERANCE_SECONDS = 0.001


def _reject_nul(value: str) -> str:
    # PostgreSQL text/jsonb cannot store U+0000; fail here with a clear 422
    # instead of an opaque 500 from the database.
    if "\x00" in value:
        raise ValueError("Text must not contain NUL characters")
    return value


class TimelineWordEdit(BaseModel):
    id: str = Field(..., min_length=1, max_length=128)
    word: str = Field(..., min_length=1, max_length=TIMELINE_MAX_WORD_CHARS)
    start: float = Field(..., ge=0, allow_inf_nan=False)
    end: float = Field(..., gt=0, allow_inf_nan=False)
    line_break_before: bool = False
    line_break_after: bool = False
    font_family: str | None = Field(None, min_length=1, max_length=128)
    font_weight: int | None = Field(None, ge=100, le=900)
    text_size: float | None = Field(None, gt=0, le=300, allow_inf_nan=False)
    color: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    font_asset_id: UUID | None = None

    @field_validator("word")
    @classmethod
    def validate_word_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Word must not be blank")
        return _reject_nul(value)


class TimelineSegmentEdit(BaseModel):
    id: str = Field(..., min_length=1, max_length=128)
    start: float = Field(..., ge=0, allow_inf_nan=False)
    end: float = Field(..., gt=0, allow_inf_nan=False)
    text: str = Field(..., min_length=1, max_length=TIMELINE_MAX_TEXT_CHARS)
    roman_text: str | None = Field(None, min_length=1, max_length=TIMELINE_MAX_TEXT_CHARS)
    urdu_text: str | None = Field(None, min_length=1, max_length=TIMELINE_MAX_TEXT_CHARS)
    emphasis: str | None = Field(None, min_length=1, max_length=TIMELINE_MAX_WORD_CHARS)
    enriched_from: str | None = Field(None, min_length=1, max_length=TIMELINE_MAX_TEXT_CHARS)
    emphasis_source: Literal["auto", "user"] | None = None
    emphasis_removed: bool = False
    emphasis_anchor_word_id: str | None = Field(None, min_length=1, max_length=128)
    emphasis_anchor_time: float | None = Field(None, ge=0, allow_inf_nan=False)
    words: list[TimelineWordEdit] = Field(
        default_factory=list, max_length=TIMELINE_MAX_WORDS_PER_SEGMENT
    )

    @field_validator("text")
    @classmethod
    def validate_caption_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Caption text must not be blank")
        return _reject_nul(value)

    @model_validator(mode="after")
    def validate_timing(self) -> "TimelineSegmentEdit":
        if self.end <= self.start:
            raise ValueError(
                f"Caption '{self.id}': end must be greater than start"
            )

        tolerance = TIMELINE_TIME_TOLERANCE_SECONDS
        previous_start: float | None = None
        for word in self.words:
            if word.end <= word.start:
                raise ValueError(
                    f"Caption '{self.id}': word '{word.id}' must have end greater than start"
                )
            if word.start < self.start - tolerance:
                raise ValueError(
                    f"Caption '{self.id}': word '{word.id}' starts before its caption"
                )
            if word.end > self.end + tolerance:
                raise ValueError(
                    f"Caption '{self.id}': word '{word.id}' ends after its caption"
                )
            if previous_start is not None and word.start < previous_start - tolerance:
                raise ValueError(
                    f"Caption '{self.id}': words must be in chronological order"
                )
            previous_start = word.start

        if self.enriched_from is not None and self.enriched_from != self.text:
            self.roman_text = None
            self.urdu_text = None
            if self.emphasis_source != "user":
                self.emphasis = None
                self.emphasis_source = None
                self.emphasis_anchor_word_id = None
                self.emphasis_anchor_time = None
            self.enriched_from = None
        if self.emphasis_removed:
            self.emphasis = None
            self.emphasis_source = "user"
        elif self.emphasis_source == "user" and self.emphasis:
            self.emphasis = self.emphasis.strip()
            if not self.emphasis:
                self.emphasis = None
                self.emphasis_removed = True
        return self


class CaptionTimelineSaveRequest(BaseModel):
    # The caption job the client was editing. Rejected if a newer job exists,
    # so edits made against old AI output can never overwrite a newer one.
    job_id: UUID
    # Version returned by the previous GET / PUT (0 = nothing saved yet).
    version: int = Field(0, ge=0)
    captions: list[TimelineSegmentEdit] = Field(
        default_factory=list, max_length=TIMELINE_MAX_SEGMENTS
    )


class CaptionTimelineSaveResponse(BaseModel):
    job_id: str
    version: int = Field(..., ge=1)
    updated_at: datetime


class CaptionTemplateSelectionRequest(BaseModel):
    template_id: str | None = Field(None, min_length=1, max_length=64)


class CaptionEnrichmentJobResponse(BaseModel):
    video_id: str
    template_id: str | None
    job_id: str | None = None
    status: Literal["queued", "processing", "completed", "failed"]
    attempts: int = 0
    error: str | None = None
    updated_at: datetime | None = None


# ==========================================
# EXPORT SCHEMAS (Active Transition Support)
# ==========================================

class CaptionExportStyle(BaseModel):
    font_family: str = "Arial"
    font_weight: int = 800
    text_size: float = 44.0
    letter_spacing: float = 0.0
    line_height: float = 1.2
    text_align: str = "center"
    text_case: str = "none"
    primary_color: str = "#FFFFFF"
    emphasis_color: str = "#22c55e"
    words_per_page: int = Field(6, ge=1, le=50)
    caption_position_x: float = 50.0
    caption_position_y: float = 80.0
    active_transition: CaptionTransition = "Fade"


class ExportCaptionWord(BaseModel):
    word: str = Field(..., min_length=1)
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    position_x: float | None = None
    position_y: float | None = None
    font_family: str | None = None
    font_weight: int | None = None
    text_size: float | None = None
    color: str | None = None


class ExportCaptionSegment(BaseModel):
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    text: str = Field(..., min_length=1)
    position_x: float | None = None
    position_y: float | None = None
    words: list[ExportCaptionWord] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_timing(self):
        if self.end <= self.start:
            raise ValueError("Caption end must be greater than start")

        for word in self.words:
            if word.end <= word.start:
                raise ValueError(
                    f"Word '{word.word}' must have end greater than start"
                )

            if word.start < self.start - 0.001:
                raise ValueError(
                    f"Word '{word.word}' starts before its caption"
                )

            if word.end > self.end + 0.001:
                raise ValueError(
                    f"Word '{word.word}' ends after its caption"
                )

        return self


class VideoMeta(BaseModel):
    width: int = Field(..., gt=0)
    height: int = Field(..., gt=0)


class CaptionExportRequest(BaseModel):
    video_meta: VideoMeta
    captions: list[ExportCaptionSegment]
    style: CaptionExportStyle