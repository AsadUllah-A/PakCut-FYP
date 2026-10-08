import uuid
from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import get_current_user
from app.supabase import supabase  # Make sure app/core/supabase.py me client initialization ho
from app.schemas.user import CurrentUser
from app.schemas.video import (
    VideoUploadCompleteRequest,
    VideoUploadInitRequest,
    VideoUploadInitResponse,
)
from app.services.r2_service import generate_presigned_upload_url

router = APIRouter(prefix="/api/videos", tags=["Videos"])


@router.post("/init-upload", response_model=VideoUploadInitResponse, status_code=status.HTTP_201_CREATED)
async def init_video_upload(
    payload: VideoUploadInitRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> VideoUploadInitResponse:
    """
    Video upload initialize karta hai:
    1. Authenticated User ki ID retrieve karta hai.
    2. Unique storage path generate karta hai.
    3. Cloudflare R2 presigned PUT URL banata hai.
    4. Supabase 'videos' table me 'pending_upload' status ke sath record insert karta hai.
    """
    try:
        user_id = str(current_user.id)
        video_id = str(uuid.uuid4())
        
        # Clean storage path string format
        storage_path = f"users/{user_id}/videos/{video_id}_{payload.file_name}"

        # Cloudflare R2 Presigned Upload URL generate karein
        upload_url = generate_presigned_upload_url(object_key=storage_path)

        # Supabase 'videos' table me record insert karein
        video_data = {
            "id": video_id,
            "user_id": user_id,
            "file_name": payload.file_name,
            "storage_path": storage_path,
            "file_size": payload.file_size,
            "status": "pending_upload",
        }

        response = supabase.table("videos").insert(video_data).execute()

        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to record video entry in database.",
            )

        return VideoUploadInitResponse(
            video_id=video_id,
            upload_url=upload_url,
            storage_path=storage_path,
        )

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Upload initialization failed: {str(e)}",
        )


@router.post("/complete-upload", status_code=status.HTTP_200_OK)
async def complete_video_upload(
    payload: VideoUploadCompleteRequest,
    current_user: CurrentUser = Depends(get_current_user),
):
    """
    Frontend se R2 upload complete hone ke baad status update karta hai.
    """
    try:
        user_id = str(current_user.id)

        # Confirm user owns the record and update status
        response = (
            supabase.table("videos")
            .update({"status": "uploaded"})
            .eq("id", payload.video_id)
            .eq("user_id", user_id)
            .execute()
        )

        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Video record not found or access denied.",
            )

        return {"message": "Video upload confirmed successfully.", "video_id": payload.video_id}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to confirm upload completion: {str(e)}",
        )