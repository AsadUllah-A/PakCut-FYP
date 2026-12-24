from __future__ import annotations

from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, Field, model_validator


class ExportCaptionWord(BaseModel):
    id: str | None = Field(None, min_length=1, max_length=128)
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
    layout_x_px: float | None = Field(None, ge=0, allow_inf_nan=False)
    layout_y_px: float | None = Field(None, ge=0, allow_inf_nan=False)
    layout_rotation: float | None = Field(None, ge=-360, le=360, allow_inf_nan=False)
    layout_scale: float | None = Field(None, gt=0, le=1, allow_inf_nan=False)
    layout_width_px: float | None = Field(None, gt=0, allow_inf_nan=False)
    layout_height_px: float | None = Field(None, gt=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_layout_placement(self) -> "ExportCaptionWord":
        placement = (
            self.layout_x_px,
            self.layout_y_px,
            self.layout_rotation,
            self.layout_scale,
            self.layout_width_px,
            self.layout_height_px,
        )
        if any(value is not None for value in placement) and any(
            value is None for value in placement
        ):
            raise ValueError("Motion placement must include coordinates, scale, and dimensions")
        return self


class ExportCaptionSegment(BaseModel):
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
    position_x: float | None = None
    position_y: float | None = None
    noun_position_x: float | None = Field(None, ge=0, le=100, allow_inf_nan=False)
    noun_position_y: float | None = Field(None, ge=0, le=100, allow_inf_nan=False)
    emphasis_position_x: float | None = Field(None, ge=0, le=100, allow_inf_nan=False)
    emphasis_position_y: float | None = Field(None, ge=0, le=100, allow_inf_nan=False)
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
    font_family: str = "Arial"
    font_weight: int = 700
    text_size: float = 60.0
    letter_spacing: float = 0.0
    line_height: float = 1.2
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
    outline_width: float = 4
    shadow_color: str = "#000000"
    shadow_blur: float = 5
    border_radius: float = 6
    text_shadow: bool = True
    metallic_effect: bool = False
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
    motion_layout: Literal[
        "line",
        "zig-zag",
        "steps",
        "stack",
        "scatter",
        "wave",
        "arc",
        "tilted",
        "pyramid",
        "big-small",
        "edges",
        "cascade",
        "circle",
    ] | None = None
    motion_seed: int = Field(0, ge=0, le=4294967295)
    motion_safe_inset_ratio: float = Field(0.05, ge=0, le=0.2, allow_inf_nan=False)
    motion_word_gap_em: float = Field(0.2, ge=0, le=2, allow_inf_nan=False)


class ExportSettings(BaseModel):
    quality: Literal["original", "480p", "720p", "1080p"] = "720p"
    frame_rate: Literal["original", "30", "25", "24"] = "original"
    file_size: Literal["best_quality", "smaller_file"] = "best_quality"


class VideoMeta(BaseModel):
    """Frame size the editor displayed. Diagnostic only: the server re-probes the real file
    and never uses these numbers to place or size captions."""

    width: int = Field(..., gt=0)
    height: int = Field(..., gt=0)


class CaptionExportRequest(BaseModel):
    video_meta: VideoMeta | None = None
    captions: list[ExportCaptionSegment]
    style: CaptionExportStyle
    export_settings: ExportSettings = Field(default_factory=ExportSettings)


class ExportProgressResponse(BaseModel):
    """Progress of a running export. ``idle`` means that no export is running."""

    stage: Literal["idle", "queued", "preparing", "rendering", "saving"] = "idle"
    percent: int = Field(0, ge=0, le=100)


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
    scope: Literal["group", "word", "noun", "emphasis"]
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