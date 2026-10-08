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