from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import get_current_user
from app.core.config import get_settings
from app.schemas.caption import (
    CaptionGenerateRequest,
    CaptionJobResponse,
    CaptionSegment,
    CaptionStatusResponse,
)
from app.schemas.user import CurrentUser
from app.services.caption_repository import CaptionJobRepository, DuplicateCaptionJobError
from app.supabase import supabase

router = APIRouter(prefix="/api/videos", tags=["Captions"])
logger = logging.getLogger(__name__)


def _owned_video(video_id: str, user_id: str) -> dict[str, Any]:
    response = (
        supabase.table("videos")
        .select("id, storage_path, status, file_size")
        .eq("id", video_id)
        .eq("user_id", user_id)
        .single()
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found or unauthorized.")
    if response.data.get("status") != "uploaded":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Video upload is not complete.")
    if not response.data.get("storage_path"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Video storage path is missing.")
    file_size = response.data.get("file_size")
    if file_size is not None and file_size > get_settings().caption_max_file_size_bytes:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Video exceeds the caption size limit.")
    return response.data


def _response(job: dict[str, Any], segments: list[dict[str, Any]] | None = None) -> CaptionJobResponse:
    captions = [
        CaptionSegment(
            start=item["start"],
            end=item["end"],
            text=item["text"],
            words=[
                {
                    "word": word["word"],
                    "start": word["start"],
                    "end": word["end"],
                }
                for word in (item.get("words") or [])
            ],
        )
        for item in (segments or [])
    ]
    return CaptionJobResponse(
        job_id=str(job["id"]),
        video_id=str(job["video_id"]),
        status=job["status"],
        method=job["method"],
        model_name=job["model_name"],
        device=job["device"],
        compute_type=job["compute_type"],
        attempts=job["attempts"],
        progress=job.get("progress", 0),
        created_at=job["created_at"],
        updated_at=job["updated_at"],
        started_at=job.get("started_at"),
        completed_at=job.get("completed_at"),
        captions=captions,
        error=job.get("error_message"),
    )


@router.post("/{video_id}/captions", response_model=CaptionJobResponse, status_code=status.HTTP_202_ACCEPTED)
async def generate_captions(
    video_id: str,
    payload: CaptionGenerateRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionJobResponse:
    _owned_video(video_id, str(current_user.id))
    repository = CaptionJobRepository(supabase)
    active = repository.find_active(video_id, str(current_user.id))
    if active:
        return _response(active)
    settings = get_settings()
    try:
        job = repository.create(
            video_id=video_id,
            user_id=str(current_user.id),
            method=payload.method,
            speaking_language=payload.speaking_language.value,
            model_name=settings.caption_model_name,
            device=settings.caption_device,
            compute_type=settings.caption_compute_type,
            max_attempts=settings.caption_max_attempts,
        )
    except DuplicateCaptionJobError:
        job = repository.find_active(video_id, str(current_user.id))
        if not job:
            raise HTTPException(status_code=503, detail="Caption job could not be scheduled.")
    logger.info(
        "Caption job scheduled job_id=%s video_id=%s status=%s progress=%s",
        job["id"],
        video_id,
        job["status"],
        job.get("progress"),
    )
    return _response(job)


@router.get("/{video_id}/captions", response_model=CaptionStatusResponse)
async def get_caption_status(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionStatusResponse:
    _owned_video(video_id, str(current_user.id))
    repository = CaptionJobRepository(supabase)
    job = repository.latest(video_id, str(current_user.id))
    if not job:
        raise HTTPException(status_code=404, detail="No caption job exists for this video.")
    if job["status"] == "processing":
        expired_job = repository.fail_if_lease_expired(
            job["id"], get_settings().caption_worker_lease_seconds
        )
        if expired_job:
            job = expired_job
            logger.warning(
                "Caption job marked failed after worker lease expiry "
                "job_id=%s video_id=%s",
                job["id"],
                video_id,
            )
    logger.info(
        "Caption job status read job_id=%s video_id=%s status=%s progress=%s",
        job["id"],
        video_id,
        job["status"],
        job.get("progress"),
    )
    return CaptionStatusResponse(
        **_response(job, repository.segments(job["id"])).model_dump()
    )


@router.post("/{video_id}/captions/cancel", status_code=status.HTTP_200_OK)
async def cancel_caption_job(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    _owned_video(video_id, str(current_user.id))
    repository = CaptionJobRepository(supabase)
    active_job = repository.find_active(video_id, str(current_user.id))
    if not active_job:
        latest_job = repository.latest(video_id, str(current_user.id))
        if not latest_job:
            raise HTTPException(status_code=404, detail="No caption job found to cancel.")
        if latest_job["status"] == "cancelled":
            return {"message": "Caption job was already cancelled.", "job_id": str(latest_job["id"])}
        raise HTTPException(status_code=409, detail="Caption job is already in a terminal state.")
    cancelled = repository.cancel_job(active_job["id"], str(current_user.id))
    if not cancelled:
        latest_job = repository.latest(video_id, str(current_user.id))
        if latest_job and latest_job["status"] == "cancelled":
            return {"message": "Caption job was already cancelled.", "job_id": str(latest_job["id"])}
        if latest_job and latest_job["status"] not in ("queued", "processing"):
            raise HTTPException(status_code=409, detail="Caption job is already in a terminal state.")
        raise HTTPException(status_code=404, detail="No active caption job found to cancel.")
    logger.info(
        "Caption job cancelled job_id=%s video_id=%s previous_status=%s",
        active_job["id"],
        video_id,
        active_job["status"],
    )
    return {"message": "Caption job cancelled successfully.", "job_id": str(active_job["id"])}