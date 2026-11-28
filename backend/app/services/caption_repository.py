from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any


class DuplicateCaptionJobError(RuntimeError):
    """Raised when the database active-job uniqueness constraint wins a race."""


class CaptionTimelineConflictError(RuntimeError):
    """The edited timeline was saved by someone else since the client loaded it."""


class CaptionTimelineNotEditableError(RuntimeError):
    """The caption job is not completed or does not belong to the caller."""


class CaptionJobRepository:
    def __init__(self, client: Any) -> None:
        self.client = client

    def find_active(self, video_id: str, user_id: str) -> dict[str, Any] | None:
        response = (
            self.client.table("caption_jobs")
            .select("*")
            .eq("video_id", video_id)
            .eq("user_id", user_id)
            .in_("status", ["queued", "processing"])
            .limit(1)
            .execute()
        )
        return response.data[0] if response.data else None

    def latest(self, video_id: str, user_id: str) -> dict[str, Any] | None:
        response = (
            self.client.table("caption_jobs")
            .select("*")
            .eq("video_id", video_id)
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        return response.data[0] if response.data else None

    def get_job_status(self, job_id: str) -> str | None:
        response = (
            self.client.table("caption_jobs")
            .select("status")
            .eq("id", job_id)
            .limit(1)
            .execute()
        )
        return response.data[0]["status"] if response.data else None

    def fail_if_lease_expired(
        self, job_id: str, stale_after_seconds: int | None = None
    ) -> dict[str, Any] | None:
        """Atomically terminalize a processing job with no live worker heartbeat."""
        now = datetime.now(timezone.utc)
        values = {
            "status": "failed",
            "error_message": "worker_lease_expired",
            "lease_expires_at": None,
            "completed_at": now.isoformat(),
            "updated_at": now.isoformat(),
        }
        response = (
            self.client.table("caption_jobs")
            .update(values)
            .eq("id", job_id)
            .eq("status", "processing")
            .lt("lease_expires_at", now.isoformat())
            .select("*")
            .execute()
        )
        if response.data:
            return response.data[0]

        if stale_after_seconds is None:
            return None

        stale_before = (now - timedelta(seconds=stale_after_seconds)).isoformat()
        response = (
            self.client.table("caption_jobs")
            .update(values)
            .eq("id", job_id)
            .eq("status", "processing")
            .lt("updated_at", stale_before)
            .select("*")
            .execute()
        )
        return response.data[0] if response.data else None

    def cancel_job(self, job_id: str, user_id: str) -> dict[str, Any] | None:
        response = (
            self.client.table("caption_jobs")
            .update(
                {
                    "status": "cancelled",
                    "error_message": None,
                    "lease_expires_at": None,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            .eq("id", job_id)
            .eq("user_id", user_id)
            .in_("status", ["queued", "processing"])
            .select("*")
            .execute()
        )
        return response.data[0] if response.data else None

    def segments(self, job_id: str) -> list[dict[str, Any]]:
        response = (
            self.client.table("caption_segments")
            .select("start_time, end_time, text, words")
            .eq("job_id", job_id)
            .order("segment_index")
            .execute()
        )
        return [
            {
                "start": item["start_time"],
                "end": item["end_time"],
                "text": item["text"],
                "words": item.get("words") or [],
            }
            for item in (response.data or [])
        ]

    def video_storage_path(self, video_id: str) -> str:
        response = (
            self.client.table("videos")
            .select("storage_path")
            .eq("id", video_id)
            .single()
            .execute()
        )
        if not response.data or not response.data.get("storage_path"):
            raise RuntimeError("Caption source video is unavailable")
        return response.data["storage_path"]

    def create(self, **values: Any) -> dict[str, Any]:
        try:
            response = self.client.table("caption_jobs").insert(values).execute()
        except Exception as exc:
            if "caption_jobs_active_video_idx" in str(exc) or "duplicate key" in str(exc).lower():
                raise DuplicateCaptionJobError from exc
            raise
        if not response.data:
            raise RuntimeError("Caption job was not persisted")
        return response.data[0]

    def claim_next(self, worker_id: str, lease_seconds: int) -> dict[str, Any] | None:
        response = self.client.rpc(
            "claim_next_caption_job",
            {"p_worker_id": worker_id, "p_lease_seconds": lease_seconds},
        ).execute()
        data = response.data
        if not data:
            return None
        if isinstance(data, dict):
            return data
        if isinstance(data, list) and isinstance(data[0], dict):
            return data[0]
        raise RuntimeError(
            "claim_next_caption_job returned an unexpected response shape"
        )

    def complete(self, job_id: str, worker_id: str, segments: list[dict[str, Any]]) -> None:
        self.client.rpc(
            "complete_caption_job",
            {
                "p_job_id": job_id,
                "p_worker_id": worker_id,
                "p_segments": [
                    {
                        "start_time": segment["start"],
                        "end_time": segment["end"],
                        "text": segment["text"],
                        "words": segment.get("words", []),
                    }
                    for segment in segments
                ],
            },
        ).execute()

    def update_progress(
        self,
        job_id: str,
        worker_id: str,
        progress: int,
        lease_seconds: int | None = None,
    ) -> None:
        self.client.rpc(
            "update_caption_job_progress",
            {
                "p_job_id": job_id,
                "p_worker_id": worker_id,
                "p_progress": max(0, min(99, progress)),
                "p_lease_seconds": lease_seconds,
            },
        ).execute()

    def retry_or_fail(
        self,
        job_id: str,
        worker_id: str,
        error_message: str,
        retry_delay_seconds: int,
    ) -> None:
        self.client.rpc(
            "retry_caption_job",
            {
                "p_job_id": job_id,
                "p_worker_id": worker_id,
                "p_error_message": error_message[:1000],
                "p_retry_delay_seconds": retry_delay_seconds,
            },
        ).execute()

    # ------------------------------------------------------------------
    # User-edited caption timeline (overlay on top of the AI transcript)
    # ------------------------------------------------------------------
    def get_timeline_edits(self, job_id: str) -> dict[str, Any] | None:
        response = (
            self.client.table("caption_timeline_edits")
            .select("segments, version, updated_at")
            .eq("job_id", job_id)
            .limit(1)
            .execute()
        )
        return response.data[0] if response.data else None

    def save_timeline_edits(
        self,
        job_id: str,
        user_id: str,
        expected_version: int,
        segments: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """Persist the edited timeline atomically (ownership + optimistic lock in SQL)."""
        try:
            response = self.client.rpc(
                "save_caption_timeline_edits",
                {
                    "p_job_id": job_id,
                    "p_user_id": user_id,
                    "p_expected_version": expected_version,
                    "p_segments": segments,
                },
            ).execute()
        except Exception as exc:
            message = str(exc)
            if "caption_timeline_version_conflict" in message:
                raise CaptionTimelineConflictError from exc
            if "caption_timeline_job_not_editable" in message:
                raise CaptionTimelineNotEditableError from exc
            raise

        data = response.data
        if isinstance(data, list):
            data = data[0] if data else None
        if not isinstance(data, dict) or "version" not in data:
            raise RuntimeError(
                "save_caption_timeline_edits returned an unexpected response shape"
            )
        return data

    def delete_timeline_edits(self, job_id: str, user_id: str) -> bool:
        """Drop the user's edits so the AI transcript is shown again."""
        response = (
            self.client.table("caption_timeline_edits")
            .delete()
            .eq("job_id", job_id)
            .eq("user_id", user_id)
            .execute()
        )
        return bool(response.data)