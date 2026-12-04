from __future__ import annotations

from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, Field, model_validator


class ExportCaptionWord(BaseModel):
    word: str = Field(..., min_length=1)
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    position_x: float | None = None
    position_y: float | None = None
    font_family: str | None = Field(None, min_length=1, max_length=128)
    font_weight: int | None = Field(None, ge=100, le=900)
    text_size: float | None = Field(None, gt=0, le=300, allow_inf_nan=False)
    color: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    font_asset_id: UUID | None = None
    line_break_before: bool = False
    line_break_after: bool = False


class ExportCaptionSegment(BaseModel):
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    text: str = Field(..., min_length=1)
    position_x: float | None = None
    position_y: float | None = None
    words: list[ExportCaptionWord] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_timing(self) -> "ExportCaptionSegment":
        if self.end <= self.start:
            raise ValueError("Caption end must be greater than start")

        for word in self.words:
            if word.end <= word.start:
                raise ValueError(f"Word '{word.word}' must have end greater than start")
            if word.start < self.start - 0.001:
                raise ValueError(f"Word '{word.word}' starts before its caption")
            if word.end > self.end + 0.001:
                raise ValueError(f"Word '{word.word}' ends after its caption")

        return self


class CaptionExportStyle(BaseModel):
    custom_font_id: UUID | None = None
    caption_direction: Literal["ltr", "rtl", "auto"] = "auto"
    font_family: str = "sans-serif"
    font_weight: int = 700
    text_size: float = 38.0
    letter_spacing: float = 0.0
    line_height: float = 1.1
    text_align: Literal["left", "center", "right"] = "center"
    text_case: Literal["none", "uppercase", "lowercase"] = "none"
    primary_color: str = "#FFFFFF"
    emphasis_color: str = "#22c55e"
    words_per_line: int = Field(
        3,
        ge=1,
        description="Positive word count used for line wrapping.",
    )
    words_per_page: int = 6
    word_layout: Literal[
        "uniform",
        "center-pop",
        "first-pop",
        "last-pop",
        "alternate-color",
        "staggered",
    ] = "uniform"
    background_color: str = "#000000"
    background_opacity: float = Field(
        0,
        ge=0,
        le=100,
        description="Frontend opacity percentage from 0 to 100.",
    )
    outline_color: str = "#000000"
    outline_width: float = 2
    shadow_color: str = "#000000"
    shadow_blur: float = 5
    border_radius: float = 6
    text_shadow: bool = False
    caption_position_x: float = 50.0
    caption_position_y: float = 80.0
    active_transition: Literal[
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
    ] = "Fade"

class VideoMeta(BaseModel):
    """Frame size the editor displayed. Diagnostic only: the server re-probes the real file
    and never uses these numbers to place or size captions."""

    width: int = Field(..., gt=0)
    height: int = Field(..., gt=0)


class CaptionExportRequest(BaseModel):
    video_meta: VideoMeta | None = None
    captions: list[ExportCaptionSegment]
    style: CaptionExportStyle


class CaptionExportResponse(BaseModel):
    video_id: str
    export_url: str
    file_name: str


class FontAssetResponse(BaseModel):
    id: UUID
    display_name: str
    family_name: str
    mime_type: str
    file_size: int
    created_at: str


class FontAssetListResponse(BaseModel):
    fonts: list[FontAssetResponse]


class PositionItem(BaseModel):
    id: str
    scope: Literal["group", "word"]
    x: float
    y: float


class CaptionEditRequest(BaseModel):
    positions: list[PositionItem]
    custom_font_id: UUID | None = None
    style: dict[str, Any] = Field(default_factory=dict)
    version: int = 0


class CaptionEditResponse(BaseModel):
    video_id: str
    positions: list[PositionItem]
    custom_font_id: UUID | None = None
    style: dict[str, Any] = Field(default_factory=dict)
    version: int


class VideoUploadInitRequest(BaseModel):
    file_name: str
    file_size: int


class VideoUploadInitResponse(BaseModel):
    video_id: str
    upload_url: str
    storage_path: str


class VideoUploadCompleteRequest(BaseModel):
    video_id: str