import asyncio
import logging
import uuid
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import get_current_user
from app.core.config import get_settings
from app.supabase import supabase
from app.schemas.user import CurrentUser
from app.schemas.video import (
    CaptionEditRequest,
    CaptionEditResponse,
    CaptionExportRequest,
    CaptionExportResponse,
    VideoUploadCompleteRequest,
    VideoUploadInitRequest,
    VideoUploadInitResponse,
)
from app.services.r2_service import (
    delete_object_from_r2,
    download_object_to_file,
    generate_presigned_download_url,
    generate_presigned_upload_url,
    upload_file_to_r2,
)
from app.services.video_export_service import (
    VideoExportError,
    build_ass,
    probe_video_dimensions,
    render_captioned_video,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/videos", tags=["Videos"])
_export_locks: dict[str, Lock] = {}
_export_locks_guard = Lock()


def _export_lock(video_id: str) -> Lock:
    with _export_locks_guard:
        return _export_locks.setdefault(video_id, Lock())


def _owned_video_record(video_id: str, user_id: str) -> dict:
    response = (
        supabase.table("videos")
        .select("id")
        .eq("id", video_id)
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if not response or not response.data:
        raise HTTPException(status_code=404, detail="Video not found or unauthorized.")
    return response.data


@router.get("/{video_id}/caption-edits", response_model=CaptionEditResponse)
async def get_caption_edits(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionEditResponse:
    _owned_video_record(video_id, str(current_user.id))
    response = (
        supabase.table("caption_edits")
        .select("positions, version")
        .eq("video_id", video_id)
        .eq("user_id", str(current_user.id))
        .maybe_single()
        .execute()
    )
    # Fix AttributeError when response or response.data is None
    data = (response.data if response else None) or {"positions": [], "version": 0}
    return CaptionEditResponse(
        video_id=video_id,
        positions=data.get("positions") or [],
        version=data.get("version", 0),
    )


@router.put("/{video_id}/caption-edits", response_model=CaptionEditResponse)
async def save_caption_edits(
    video_id: str,
    payload: CaptionEditRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionEditResponse:
    user_id = str(current_user.id)
    _owned_video_record(video_id, user_id)
    current_version = payload.version or 0
    try:
        response = supabase.rpc(
            "save_caption_edits",
            {
                "p_video_id": video_id,
                "p_user_id": user_id,
                "p_positions": [position.model_dump() for position in payload.positions],
                "p_expected_version": current_version,
            },
        ).execute()
    except Exception as exc:
        if "version conflict" in str(exc).lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Caption edits changed in another session. Reload before saving.",
            ) from exc
        raise HTTPException(status_code=500, detail="Caption edits could not be saved.") from exc

    if not response or not response.data:
        raise HTTPException(status_code=500, detail="Caption edits could not be saved.")

    result = response.data[0]
    return CaptionEditResponse(
        video_id=video_id,
        positions=payload.positions,
        version=result["version"],
    )


@router.post("/init-upload", response_model=VideoUploadInitResponse, status_code=status.HTTP_201_CREATED)
async def init_video_upload(
    payload: VideoUploadInitRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> VideoUploadInitResponse:
    try:
        user_id = str(current_user.id)
        video_id = str(uuid.uuid4())
        
        storage_path = f"users/{user_id}/videos/{video_id}_{payload.file_name}"
        upload_url = generate_presigned_upload_url(object_key=storage_path)

        video_data = {
            "id": video_id,
            "user_id": user_id,
            "file_name": payload.file_name,
            "storage_path": storage_path,
            "file_size": payload.file_size,
            "status": "pending_upload",
        }

        response = supabase.table("videos").insert(video_data).execute()

        if not response or not response.data:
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
    try:
        user_id = str(current_user.id)

        response = (
            supabase.table("videos")
            .update({"status": "uploaded"})
            .eq("id", payload.video_id)
            .eq("user_id", user_id)
            .execute()
        )

        if not response or not response.data:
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


@router.get("/{video_id}/playback-url", status_code=status.HTTP_200_OK)
async def get_video_playback_url(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
):
    try:
        user_id = str(current_user.id)
        response = (
            supabase.table("videos")
            .select("storage_path")
            .eq("id", video_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )

        if not response or not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Video not found or unauthorized.",
            )

        storage_path = response.data.get("storage_path")
        if not storage_path:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Video storage path is missing.",
            )

        return {
            "video_id": video_id,
            "video_url": generate_presigned_download_url(storage_path),
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate video playback URL: {str(e)}",
        )


@router.post("/{video_id}/export", response_model=CaptionExportResponse)
async def export_captioned_video(
    video_id: str,
    payload: CaptionExportRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionExportResponse:
    user_id = str(current_user.id)
    response = (
        supabase.table("videos")
        .select("id, storage_path, file_name, status")
        .eq("id", video_id)
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if not response or not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found or unauthorized.")
    if response.data.get("status") != "uploaded" or not response.data.get("storage_path"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Video upload is not complete.")
    if not payload.captions:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="At least one caption is required for export.")

    lock = _export_lock(video_id)
    if not lock.acquire(blocking=False):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An export is already in progress for this video.")

    export_key = f"users/{user_id}/videos/{video_id}/exports/captioned.mp4"
    try:
        def process_export() -> None:
            with TemporaryDirectory(prefix="pakcut-export-") as temp_dir:
                directory = Path(temp_dir)
                suffix = Path(response.data["storage_path"]).suffix or ".video"
                source = (directory / "source").with_suffix(suffix)
                ass_file = directory / "captions.ass"
                output = directory / "captioned.mp4"
                download_object_to_file(response.data["storage_path"], source)
                video_width, video_height = probe_video_dimensions(source, get_settings().ffprobe_binary)
                ass_file.write_text(
                    build_ass(payload.captions, payload.style, video_width, video_height),
                    encoding="utf-8",
                )
                render_captioned_video(source, ass_file, output, get_settings().ffmpeg_binary)
                upload_file_to_r2(output, export_key)

        await asyncio.to_thread(process_export)
        db_response = (
            supabase.table("videos")
            .update({"export_storage_path": export_key})
            .eq("id", video_id)
            .eq("user_id", user_id)
            .execute()
        )
        if not db_response or not db_response.data:
            delete_object_from_r2(export_key)
            raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to save export metadata.")
        return CaptionExportResponse(
            video_id=video_id,
            export_url=generate_presigned_download_url(
                export_key,
                download_name=f"pakcut-captioned-{video_id}.mp4",
            ),
            file_name=f"pakcut-captioned-{video_id}.mp4",
        )
    except HTTPException:
        raise
    except VideoExportError as exc:
        logger.error("Video export failed for video %s: %s", video_id, exc)
        delete_object_from_r2(export_key)
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unexpected error exporting video %s", video_id)
        delete_object_from_r2(export_key)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Captioned video export failed.") from exc
    finally:
        lock.release()


@router.delete("/{video_id}", status_code=status.HTTP_200_OK)
async def cancel_or_delete_video(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
):
    try:
        user_id = str(current_user.id)

        video_response = (
            supabase.table("videos")
            .select("storage_path, export_storage_path")
            .eq("id", video_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )

        if not video_response or not video_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Video not found or unauthorized.",
            )

        storage_path = video_response.data.get("storage_path")
        export_storage_path = video_response.data.get("export_storage_path")

        if storage_path:
            delete_object_from_r2(storage_path)
        if export_storage_path:
            delete_object_from_r2(export_storage_path)

        db_delete_response = (
            supabase.table("videos")
            .delete()
            .eq("id", video_id)
            .eq("user_id", user_id)
            .execute()
        )

        if not db_delete_response or not db_delete_response.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to delete video record from database.",
            )

        return {
            "message": "Video cancelled and successfully removed from Cloudflare R2 and Database.",
            "video_id": video_id,
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to cancel/delete video: {str(e)}",
        )