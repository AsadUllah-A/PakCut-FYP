import asyncio
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import Response

from app.api.dependencies import get_current_user
from app.core.caption_templates import ENRICHED_CAPTION_TEMPLATE_NAMES
from app.core.config import get_settings
from app.core.media_lock import media_work_lock
from app.supabase import supabase
from app.schemas.user import CurrentUser
from app.schemas.video import (
    CaptionEditRequest,
    CaptionEditResponse,
    CaptionExportRequest,
    CaptionExportResponse,
    ExportProgressResponse,
    FontAssetListResponse,
    FontAssetResponse,
    VideoUploadCompleteRequest,
    VideoUploadInitRequest,
    VideoUploadInitResponse,
)
from app.services.r2_service import (
    delete_object_from_r2,
    delete_font_from_r2,
    download_font_to_file,
    download_object_to_file,
    generate_presigned_download_url,
    generate_presigned_upload_url,
    upload_bytes_to_r2,
    upload_file_to_r2,
)
from app.services.export_progress import (
    finish_export_progress,
    get_export_progress,
    start_export_progress,
)
from app.services.font_service import FontValidationError, validate_font
from app.services.caption_enrichment import emphasis_is_whole_word
from app.services.video_export_service import (
    VideoExportError,
    build_ass,
    prepare_fonts_dir,
    probe_video_dimensions,
    render_captioned_video,
)

logger = logging.getLogger(__name__)

# MAIN ROUTER DEFINITION REQUIRED BY main.py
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


def _font_asset_response(data: dict) -> FontAssetResponse:
    return FontAssetResponse(
        id=data["id"],
        display_name=data["display_name"],
        family_name=data["family_name"],
        mime_type=data["mime_type"],
        file_size=data["file_size"],
        created_at=str(data["created_at"]),
    )


def _owned_font_record(font_id: str, user_id: str, include_deleted: bool = False) -> dict:
    query = (
        supabase.table("font_assets")
        .select("id, user_id, display_name, family_name, storage_key, mime_type, file_size, created_at, deleted_at")
        .eq("id", font_id)
        .eq("user_id", user_id)
    )
    if not include_deleted:
        query = query.is_("deleted_at", "null")
    response = query.maybe_single().execute()
    if not response or not response.data:
        raise HTTPException(status_code=404, detail="Font not found or unauthorized.")
    return response.data


@router.post("/fonts", response_model=FontAssetResponse, status_code=status.HTTP_201_CREATED)
async def upload_caption_font(
    
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(get_current_user),
) -> FontAssetResponse:
    user_id = str(current_user.id)
    try:
        content = await file.read()
        logger.info(
    "Font upload diagnostics: filename=%r, content_type=%r, size=%d, signature=%s",
    file.filename,
    file.content_type,
    len(content),
    content[:4].hex(),
)
        validated = validate_font(
            file.filename or "",
            content,
            file.content_type,
        )
    except FontValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    storage_key = f"users/{user_id}/caption-fonts/{validated.asset_id}/font{validated.extension}"
    try:
        upload_bytes_to_r2(content, storage_key, validated.mime_type)
        response = (
            supabase.table("font_assets")
            .insert(
                {
                    "id": str(validated.asset_id),
                    "user_id": user_id,
                    "display_name": validated.display_name,
                    "family_name": validated.family_name,
                    "storage_key": storage_key,
                    "mime_type": validated.mime_type,
                    "file_size": validated.file_size,
                }
            )
            .execute()
        )
        if not response or not response.data:
            raise RuntimeError("Font metadata could not be saved.")
    except Exception as exc:
        delete_font_from_r2(storage_key)
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(status_code=500, detail="Font upload could not be completed.") from exc

    return _font_asset_response(response.data[0])


@router.get("/fonts", response_model=FontAssetListResponse)
async def list_caption_fonts(
    current_user: CurrentUser = Depends(get_current_user),
) -> FontAssetListResponse:
    response = (
        supabase.table("font_assets")
        .select("id, display_name, family_name, mime_type, file_size, created_at")
        .eq("user_id", str(current_user.id))
        .is_("deleted_at", "null")
        .order("created_at", desc=True)
        .execute()
    )
    return FontAssetListResponse(fonts=[_font_asset_response(item) for item in (response.data or [])])


@router.get("/fonts/{font_id}", response_model=FontAssetResponse)
async def get_caption_font(
    font_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> FontAssetResponse:
    return _font_asset_response(_owned_font_record(font_id, str(current_user.id)))


@router.get("/fonts/{font_id}/file")
async def download_caption_font(
    font_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> Response:
    record = _owned_font_record(font_id, str(current_user.id))
    try:
        with TemporaryDirectory(prefix="pakcut-font-preview-") as temp_dir:
            destination = Path(temp_dir) / Path(record["storage_key"]).name
            download_object_to_file(record["storage_key"], destination)
            content = destination.read_bytes()
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Font file is unavailable.") from exc
    return Response(content=content, media_type=record["mime_type"])


@router.delete("/fonts/{font_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_caption_font(
    font_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> None:
    user_id = str(current_user.id)
    record = _owned_font_record(font_id, user_id)
    references = (
        supabase.table("caption_edits")
        .select("video_id")
        .eq("user_id", user_id)
        .eq("custom_font_id", font_id)
        .limit(1)
        .execute()
    )
    if references and references.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Select another font before removing this font.",
        )
    try:
        update = (
            supabase.table("font_assets")
            .update({"deleted_at": datetime.now(timezone.utc).isoformat()})
            .eq("id", font_id)
            .eq("user_id", user_id)
            .is_("deleted_at", "null")
            .execute()
        )
        if not update or not update.data:
            raise RuntimeError("Font metadata could not be retired.")
        if not delete_font_from_r2(record["storage_key"]):
            raise RuntimeError("Font file could not be removed.")
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Font could not be removed safely.") from exc


@router.get("/{video_id}/caption-edits", response_model=CaptionEditResponse)
async def get_caption_edits(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionEditResponse:
    _owned_video_record(video_id, str(current_user.id))
    response = (
        supabase.table("caption_edits")
        .select("positions, custom_font_id, style, version")
        .eq("video_id", video_id)
        .eq("user_id", str(current_user.id))
        .maybe_single()
        .execute()
    )
    data = (response.data if response else None) or {
        "positions": [],
        "custom_font_id": None,
        "style": {},
        "version": 0,
    }
    return CaptionEditResponse(
        video_id=video_id,
        positions=data.get("positions") or [],
        custom_font_id=data.get("custom_font_id"),
        style=data.get("style") or {},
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
                "p_custom_font_id": str(payload.custom_font_id) if payload.custom_font_id else None,
                "p_style": payload.style,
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
        custom_font_id=result.get("custom_font_id"),
        style=result.get("style") or {},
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


@router.get("/{video_id}/export-progress", response_model=ExportProgressResponse)
async def get_video_export_progress(
    video_id: str,
    current_user: CurrentUser = Depends(get_current_user),
) -> ExportProgressResponse:
    # Exports are stored per user, so another user's video simply reads as "idle".
    stage, percent = get_export_progress(str(current_user.id), video_id)
    return ExportProgressResponse(stage=stage, percent=percent)


@router.post("/{video_id}/export", response_model=CaptionExportResponse)
async def export_captioned_video(
    video_id: str,
    payload: CaptionExportRequest,
    current_user: CurrentUser = Depends(get_current_user),
) -> CaptionExportResponse:
    user_id = str(current_user.id)
    response = (
        supabase.table("videos")
        .select("id, storage_path, file_name, status, template_id")
        .eq("id", video_id)
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if not response or not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found or unauthorized.")
    if response.data.get("status") != "uploaded" or not response.data.get("storage_path"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Video upload is not complete.")
    template_id = response.data.get("template_id")
    if template_id in ENRICHED_CAPTION_TEMPLATE_NAMES:
        if any(
            not caption.urdu_text
            or caption.enriched_from != caption.text
            or (
                template_id == "noun_pop"
                and caption.emphasis_source != "user"
                and not caption.emphasis_removed
                and caption.emphasis is not None
                and not caption.roman_text
            )
            for caption in payload.captions
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"{ENRICHED_CAPTION_TEMPLATE_NAMES[template_id]} enrichment is "
                    "incomplete. Retry enrichment before exporting."
                ),
            )
        payload.captions = [
            caption.model_copy(
                update={
                    "emphasis": caption.emphasis
                    if caption.emphasis_source == "user"
                    or caption.emphasis_removed
                    or (
                        caption.emphasis
                    and caption.roman_text
                    and emphasis_is_whole_word(
                        caption.roman_text, caption.emphasis
                    )
                    )
                    else None
                }
            )
            for caption in payload.captions
        ]
    font_ids = {
        str(word.font_asset_id)
        for caption in payload.captions
        for word in caption.words
        if word.font_asset_id
    }
    if payload.style.custom_font_id:
        font_ids.add(str(payload.style.custom_font_id))
    font_records = {
        font_id: _owned_font_record(font_id, user_id)
        for font_id in font_ids
    }

    lock = _export_lock(video_id)
    if not lock.acquire(blocking=False):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An export is already in progress for this video.")

    export_key = f"users/{user_id}/videos/{video_id}/exports/captioned.mp4"
    progress = start_export_progress(user_id, video_id)
    try:
        def process_export() -> None:
            with TemporaryDirectory(prefix="pakcut-export-") as temp_dir:
                directory = Path(temp_dir)
                suffix = Path(response.data["storage_path"]).suffix or ".video"
                source = (directory / "source").with_suffix(suffix)
                output = directory / "captioned.mp4"
                export_style = payload.style
                fonts_dir = None
                progress.preparing()
                download_object_to_file(response.data["storage_path"], source)
                progress.preparing(0.6)
                font_families: dict[str, str] = {}
                if font_records:
                    fonts_dir = directory / "fonts"
                    fonts_dir.mkdir()
                    for font_id, font_record in font_records.items():
                        suffix = Path(font_record["storage_key"]).suffix
                        font_path = fonts_dir / f"{font_id}{suffix}"
                        download_font_to_file(font_record["storage_key"], font_path)
                        validated = validate_font(
                            font_record["display_name"],
                            font_path.read_bytes(),
                            font_record["mime_type"],
                        )
                        if validated.family_name != font_record["family_name"]:
                            raise VideoExportError(
                                "Stored font metadata does not match the font file."
                            )
                        font_families[font_id] = validated.family_name
                    if payload.style.custom_font_id:
                        export_style = payload.style.model_copy(
                            update={
                                "font_family": font_families[
                                    str(payload.style.custom_font_id)
                                ]
                            }
                        )
                export_captions = [
                    caption.model_copy(
                        update={
                            "words": [
                                word.model_copy(
                                    update={
                                        "font_family": font_families[
                                            str(word.font_asset_id)
                                        ]
                                    }
                                )
                                if word.font_asset_id
                                else word
                                for word in caption.words
                            ]
                        }
                    )
                    for caption in payload.captions
                ]
                font_specs = [
                    (export_style.font_family, export_style.font_weight),
                    ("Noto Sans Arabic", 400),
                ]
                font_specs.extend(
                    (word.font_family or export_style.font_family,
                     word.font_weight or export_style.font_weight)
                    for caption in export_captions
                    for word in caption.words
                )
                if template_id == "noun_pop":
                    font_specs.extend(
                        [("Anton", 400), ("Noto Nastaliq Urdu", 400)]
                    )
                elif template_id == "word_layers":
                    font_specs.extend(
                        [("Bebas Neue", 400), ("Noto Nastaliq Urdu", 400)]
                    )
                video_width, video_height = probe_video_dimensions(source, get_settings().ffprobe_binary)
                if payload.video_meta and (
                    payload.video_meta.width != video_width or payload.video_meta.height != video_height
                ):
                    # Captions are placed in percent of the frame, so a different size is harmless
                    # on its own, but it means the editor and the export disagree about the video.
                    logger.warning(
                        "Caption export frame size differs from the editor video_id=%s editor=%sx%s export=%sx%s",
                        video_id,
                        payload.video_meta.width,
                        payload.video_meta.height,
                        video_width,
                        video_height,
                    )
                # Custom font + packaged fonts in one directory, used by BOTH the size calibration
                # in build_ass and libass (fontsdir) so they read the very same font files.
                merged_fonts_dir = prepare_fonts_dir(
                    directory,
                    fonts_dir,
                    font_specs=font_specs if payload.captions else (),
                )
                ass_file = None
                if payload.captions:
                    ass_file = directory / "captions.ass"
                    ass_file.write_text(
                        build_ass(
                            export_captions,
                            export_style,
                            video_width,
                            video_height,
                            font_dirs=(merged_fonts_dir,) if merged_fonts_dir else None,
                            template_id=template_id,
                        ),
                        encoding="utf-8",
                    )
                progress.rendering()
                render_captioned_video(
                    source,
                    ass_file,
                    output,
                    get_settings().ffmpeg_binary,
                    fonts_dir=merged_fonts_dir or fonts_dir,
                    export_settings=payload.export_settings,
                    on_progress=progress.rendering,
                    ffprobe_binary=get_settings().ffprobe_binary,
                )
                progress.saving()
                output_size = output.stat().st_size
                upload_file_to_r2(
                    output,
                    export_key,
                    on_bytes=lambda count: progress.add_uploaded_bytes(count, output_size),
                )

        def process_export_in_turn() -> None:
            # Waits for a running caption job or another export to finish first.
            with media_work_lock:
                process_export()

        await asyncio.to_thread(process_export_in_turn)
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
        finish_export_progress(user_id, video_id)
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