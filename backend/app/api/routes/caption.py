from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import get_current_user
from app.core.caption_templates import (
    CAPTION_TEMPLATE_IDS,
    ENRICHED_CAPTION_TEMPLATE_NAMES,
)
from app.core.config import get_settings
from app.schemas.caption import (
    CaptionEnrichmentJobResponse,
    CaptionGenerateRequest,
    CaptionJobResponse,
    CaptionSegment,
    CaptionStatusResponse,
    CaptionTemplateSelectionRequest,
    CaptionTimelineSaveRequest,
    CaptionTimelineSaveResponse,
    TimelineSegmentEdit,
)
from app.schemas.user import CurrentUser
from app.services.caption_repository import (
    CaptionJobRepository,
    CaptionTimelineConflictError,
    CaptionTimelineNotEditableError,
    DuplicateCaptionJobError,
)
from app.services.caption_enrichment_repository import (
    CaptionEnrichmentRepository,
    DuplicateCaptionEnrichmentJobError,
)
from app.services.caption_timeline import (
    CaptionTimelineValidationError,
    build_timeline_segments,
)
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


def _response(
    job: dict[str, Any],
    segments: list[dict[str, Any]] | None = None,
    *,
    captions_version: int = 0,
    captions_edited: bool = False,
) -> CaptionJobResponse:
    captions: list[CaptionSegment] = []
    for index, item in enumerate(segments or []):
        # The AI transcript has no stored ids; derive them from the position so
        # they match the ids the editor already uses (and that saved caption
        # positions are keyed by). Edited timelines carry their own ids.
        segment_id = item.get("id") or f"segment-{index + 1}"
        captions.append(
            CaptionSegment(
                id=segment_id,
                start=item["start"],
                end=item["end"],
                text=item["text"],
                roman_text=item.get("roman_text"),
                urdu_text=item.get("urdu_text"),
                emphasis=item.get("emphasis"),
                enriched_from=item.get("enriched_from"),
                emphasis_source=item.get("emphasis_source"),
                emphasis_removed=item.get("emphasis_removed", False),
                emphasis_anchor_word_id=item.get("emphasis_anchor_word_id"),
                emphasis_anchor_time=item.get("emphasis_anchor_time"),
                words=[
                    {
                        "id": word.get("id") or f"{segment_id}-w-{word_index}",
                        "word": word["word"],
                        "start": word["start"],
                        "end": word["end"],
                        "font_family": word.get("font_family"),
                        "font_weight": word.get("font_weight"),
                        "text_size": word.get("text_size"),
                        "color": word.get("color"),
                        "font_asset_id": word.get("font_asset_id"),
                        "line_break_before": word.get("line_break_before", False),
                        "line_break_after": word.get("line_break_after", False),
                    }
                    for word_index, word in enumerate(item.get("words") or [])
                ],
            )
        )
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
        captions_version=captions_version,
        captions_edited=captions_edited,
        error=job.get("error_message"),
    )


def _effective_segments(
    job: dict[str, Any], repository: CaptionJobRepository
) -> tuple[list[dict[str, Any]], int, bool]:
    """Captions the editor should show: the user's edits if any, else the AI output."""
    if job["status"] == "completed":
        edits = repository.get_timeline_edits(str(job["id"]))
        if edits:
            return edits.get("segments") or [], int(edits["version"]), True
    return repository.segments(job["id"]), 0, False


def _status_response(
    job: dict[str, Any], repository: CaptionJobRepository
) -> CaptionStatusResponse:
    segments, version, edited = _effective_segments(job, repository)
    return CaptionStatusResponse(
        **_response(
            job,
            segments,
            captions_version=version,
            captions_edited=edited,
        ).model_dump()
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
    return _status_response(job, repository)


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


@router.put(
    "/{video_id}/captions/timeline",
    response_model=CaptionTimelineSaveResponse,
)
async def save_caption_timeline(
    video_id: str,
    payload: CaptionTimelineSaveRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionTimelineSaveResponse:
    """Persist the user's edited caption timeline (timing, text, added/removed captions)."""
    user_id = str(current_user.id)
    _owned_video(video_id, user_id)
    repository = CaptionJobRepository(supabase)

    job = repository.latest(video_id, user_id)
    if not job:
        raise HTTPException(status_code=404, detail="No caption job exists for this video.")
    if str(job["id"]) != str(payload.job_id):
        raise HTTPException(
            status_code=409,
            detail="A newer caption job exists for this video. Reload the editor.",
        )
    if job["status"] != "completed":
        raise HTTPException(
            status_code=409,
            detail="Captions can be edited only after transcription has completed.",
        )

    existing_edits = repository.get_timeline_edits(str(job["id"]))
    previous_by_id = {
        str(item.get("id")): item
        for item in (existing_edits or {}).get("segments", [])
        if item.get("id") is not None
    }
    enrichment_fields = ("roman_text", "urdu_text", "emphasis", "enriched_from")
    for caption in payload.captions:
        previous = previous_by_id.get(caption.id)
        if previous is None:
            continue
        if previous.get("text") != caption.text:
            for field in enrichment_fields:
                setattr(caption, field, None)
            continue
        for field in enrichment_fields:
            if field not in caption.model_fields_set:
                setattr(caption, field, previous.get(field))

    try:
        segments = build_timeline_segments(
            payload.captions,
            max_end_seconds=float(get_settings().caption_max_duration_seconds),
        )
    except CaptionTimelineValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        saved = repository.save_timeline_edits(
            str(job["id"]), user_id, payload.version, segments
        )
    except CaptionTimelineConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail="Captions were changed in another session. Reload before saving.",
        ) from exc
    except CaptionTimelineNotEditableError as exc:
        raise HTTPException(
            status_code=409,
            detail="Captions can be edited only after transcription has completed.",
        ) from exc

    logger.info(
        "Caption timeline saved job_id=%s video_id=%s segments=%d version=%s",
        job["id"],
        video_id,
        len(segments),
        saved["version"],
    )
    return CaptionTimelineSaveResponse(
        job_id=str(job["id"]),
        version=int(saved["version"]),
        updated_at=saved["updated_at"],
    )


@router.delete(
    "/{video_id}/captions/timeline",
    response_model=CaptionStatusResponse,
)
async def reset_caption_timeline(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionStatusResponse:
    """Discard the user's edits and return the original AI captions."""
    user_id = str(current_user.id)
    _owned_video(video_id, user_id)
    repository = CaptionJobRepository(supabase)

    job = repository.latest(video_id, user_id)
    if not job:
        raise HTTPException(status_code=404, detail="No caption job exists for this video.")
    if job["status"] != "completed":
        raise HTTPException(
            status_code=409,
            detail="Captions can be reset only after transcription has completed.",
        )

    removed = repository.delete_timeline_edits(str(job["id"]), user_id)
    logger.info(
        "Caption timeline reset job_id=%s video_id=%s had_edits=%s",
        job["id"],
        video_id,
        removed,
    )
    return _status_response(job, repository)


def _template_job_response(
    video_id: str,
    template_id: str | None,
    job: dict[str, Any] | None = None,
) -> CaptionEnrichmentJobResponse:
    return CaptionEnrichmentJobResponse(
        video_id=video_id,
        template_id=template_id,
        job_id=str(job["id"]) if job else None,
        status=job["status"] if job else "completed",
        attempts=int(job.get("attempts", 0)) if job else 0,
        error=job.get("error_message") if job else None,
        updated_at=job.get("updated_at") if job else None,
    )


def _segments_with_ids(
    job: dict[str, Any], repository: CaptionJobRepository
) -> tuple[list[dict[str, Any]], int, bool]:
    edits = repository.get_timeline_edits(str(job["id"]))
    if edits:
        return edits.get("segments") or [], int(edits["version"]), True

    segments: list[dict[str, Any]] = []
    for index, item in enumerate(repository.segments(str(job["id"]))):
        segment_id = str(item.get("id") or f"segment-{index + 1}")
        words = [
            {
                **word,
                "id": str(word.get("id") or f"{segment_id}-w-{word_index}"),
                "line_break_before": bool(word.get("line_break_before", False)),
                "line_break_after": bool(word.get("line_break_after", False)),
            }
            for word_index, word in enumerate(item.get("words") or [])
        ]
        segments.append({**item, "id": segment_id, "words": words})
    return segments, 0, False


def _ensure_timeline_overlay(
    job: dict[str, Any],
    user_id: str,
    repository: CaptionJobRepository,
    segments: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    try:
        normalized = build_timeline_segments(
            [
                TimelineSegmentEdit.model_validate(
                    {
                        "id": segment["id"],
                        "start": segment["start"],
                        "end": segment["end"],
                        "text": segment["text"],
                        "words": segment.get("words") or [],
                    }
                )
                for segment in segments
            ],
            max_end_seconds=float(get_settings().caption_max_duration_seconds),
        )
        repository.save_timeline_edits(str(job["id"]), user_id, 0, normalized)
        return normalized
    except CaptionTimelineConflictError:
        edits = repository.get_timeline_edits(str(job["id"]))
        if edits:
            return edits.get("segments") or []
        raise HTTPException(
            status_code=409,
            detail="Captions changed while the template was being applied. Retry.",
        )
    except CaptionTimelineValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _owned_template_video(video_id: str, user_id: str) -> dict[str, Any]:
    response = (
        supabase.table("videos")
        .select("id, template_id")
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
    return response.data


@router.put(
    "/{video_id}/caption-template",
    response_model=CaptionEnrichmentJobResponse,
)
async def select_caption_template(
    video_id: str,
    payload: CaptionTemplateSelectionRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionEnrichmentJobResponse:
    user_id = str(current_user.id)
    if payload.template_id is not None and payload.template_id not in CAPTION_TEMPLATE_IDS:
        raise HTTPException(status_code=422, detail="Unknown caption template.")

    _owned_template_video(video_id, user_id)
    if payload.template_id in ENRICHED_CAPTION_TEMPLATE_NAMES:
        caption_repository = CaptionJobRepository(supabase)
        caption_job = caption_repository.latest(video_id, user_id)
        if not caption_job or caption_job.get("status") != "completed":
            raise HTTPException(
                status_code=409,
                detail=(
                    "Captions must finish processing before "
                    f"{ENRICHED_CAPTION_TEMPLATE_NAMES[payload.template_id]} can be applied."
                ),
            )

    updated = (
        supabase.table("videos")
        .update({"template_id": payload.template_id})
        .eq("id", video_id)
        .eq("user_id", user_id)
        .select("id, template_id")
        .execute()
    )
    if not updated or not updated.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found or unauthorized.",
        )
    selected_template_id = updated.data[0].get("template_id")
    if selected_template_id not in ENRICHED_CAPTION_TEMPLATE_NAMES:
        return _template_job_response(video_id, selected_template_id)

    caption_repository = CaptionJobRepository(supabase)

    enrichment_repository = CaptionEnrichmentRepository(supabase)
    active = enrichment_repository.find_active(video_id, user_id)
    if active:
        return _template_job_response(video_id, selected_template_id, active)

    segments, _, has_edits = _segments_with_ids(caption_job, caption_repository)
    if not has_edits:
        segments = _ensure_timeline_overlay(
            caption_job, user_id, caption_repository, segments
        )

    requested = [
        {"id": str(item["id"]), "text": item["text"]}
        for item in segments
        if item.get("enriched_from") != item.get("text")
    ]
    if not requested:
        previous = enrichment_repository.latest(video_id, user_id)
        return _template_job_response(video_id, selected_template_id, previous)

    try:
        enrichment_job = enrichment_repository.create(
            video_id=video_id,
            user_id=user_id,
            caption_job_id=str(caption_job["id"]),
            captions=requested,
        )
    except DuplicateCaptionEnrichmentJobError:
        enrichment_job = enrichment_repository.find_active(video_id, user_id)
        if not enrichment_job:
            raise HTTPException(
                status_code=503,
                detail="Caption enrichment could not be scheduled.",
            )
    return _template_job_response(video_id, selected_template_id, enrichment_job)


@router.get(
    "/{video_id}/caption-template",
    response_model=CaptionEnrichmentJobResponse,
)
async def get_caption_template_status(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionEnrichmentJobResponse:
    user_id = str(current_user.id)
    video = _owned_template_video(video_id, user_id)
    repository = CaptionEnrichmentRepository(supabase)
    job = repository.find_active(video_id, user_id)
    if job:
        return _template_job_response(video_id, video.get("template_id"), job)

    job = repository.latest(video_id, user_id)
    if (
        video.get("template_id") in ENRICHED_CAPTION_TEMPLATE_NAMES
        and job
        and job.get("status") == "completed"
    ):
        caption_repository = CaptionJobRepository(supabase)
        caption_job = caption_repository.latest(video_id, user_id)
        if caption_job and caption_job.get("status") == "completed":
            segments, _, has_edits = _segments_with_ids(caption_job, caption_repository)
            if not has_edits:
                segments = _ensure_timeline_overlay(
                    caption_job, user_id, caption_repository, segments
                )
            requested = [
                {"id": str(item["id"]), "text": item["text"]}
                for item in segments
                if item.get("enriched_from") != item.get("text")
            ]
            if requested:
                try:
                    job = repository.create(
                        video_id=video_id,
                        user_id=user_id,
                        caption_job_id=str(caption_job["id"]),
                        captions=requested,
                    )
                except DuplicateCaptionEnrichmentJobError:
                    job = repository.find_active(video_id, user_id)
                    if not job:
                        raise HTTPException(
                            status_code=503,
                            detail="Caption enrichment could not be scheduled.",
                        )
    return _template_job_response(video_id, video.get("template_id"), job)