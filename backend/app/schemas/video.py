from pydantic import BaseModel, Field
from typing import Optional


class VideoUploadInitRequest(BaseModel):
    file_name: str = Field(..., example="my_raw_video.mp4")
    file_size: int = Field(..., gt=0, description="File size in bytes")

class VideoUploadInitResponse(BaseModel):
    video_id: str
    upload_url: str
    storage_path: str

class VideoUploadCompleteRequest(BaseModel):
    video_id: str


class ExportCaptionWord(BaseModel):
    word: str = Field(..., min_length=1, max_length=500)
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)


class ExportCaptionSegment(BaseModel):
    start: float = Field(..., ge=0)
    end: float = Field(..., gt=0)
    text: str = Field(..., min_length=1, max_length=5000)
    words: list[ExportCaptionWord] = Field(default_factory=list)


class CaptionExportStyle(BaseModel):
    font_family: str = Field(default="sans-serif", min_length=1, max_length=100)
    font_weight: int = Field(default=700, ge=100, le=900)
    text_size: float = Field(default=38, gt=0, le=300)
    letter_spacing: float = Field(default=0, ge=-20, le=100)
    line_height: float = Field(default=1.1, gt=0, le=5)
    text_align: str = Field(default="center", pattern="^(left|center|right)$")
    text_case: str = Field(default="none", pattern="^(none|uppercase|lowercase)$")
    primary_color: str = Field(default="#FFFFFF", pattern="^#[0-9A-Fa-f]{6}$")
    emphasis_color: str = Field(default="#22c55e", pattern="^#[0-9A-Fa-f]{6}$")
    words_per_page: int = Field(default=6, ge=1, le=50)
    caption_position_x: float = Field(default=50, ge=0, le=100)
    caption_position_y: float = Field(default=80, ge=0, le=100)


class CaptionExportRequest(BaseModel):
    captions: list[ExportCaptionSegment] = Field(default_factory=list)
    style: CaptionExportStyle = Field(default_factory=CaptionExportStyle)


class CaptionExportResponse(BaseModel):
    video_id: str
    export_url: str
    file_name: str