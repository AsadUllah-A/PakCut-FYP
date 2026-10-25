from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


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


class CaptionExportStyle(BaseModel):
    font_family: str = "sans-serif"
    font_weight: int = 700
    text_size: float = 38.0
    letter_spacing: float = 0.0
    line_height: float = 1.1
    text_align: Literal["left", "center", "right"] = "center"
    text_case: Literal["none", "uppercase", "lowercase"] = "none"
    primary_color: str = "#FFFFFF"
    emphasis_color: str = "#22c55e"
    words_per_page: int = 6
    caption_position_x: float = 50.0
    caption_position_y: float = 80.0


class CaptionExportRequest(BaseModel):
    captions: list[ExportCaptionSegment]
    style: CaptionExportStyle


class CaptionExportResponse(BaseModel):
    video_id: str
    export_url: str
    file_name: str


class PositionItem(BaseModel):
    id: str
    scope: Literal["group", "word"]
    x: float
    y: float


class CaptionEditRequest(BaseModel):
    positions: list[PositionItem]
    version: int = 0


class CaptionEditResponse(BaseModel):
    video_id: str
    positions: list[PositionItem]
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